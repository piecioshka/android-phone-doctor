// Android Phone Doctor's bridge to libmtp: one process per USB session, one JSON event per stdout line.
//
// One-shot by design: it exits as soon as the phone disappears and the app starts
// it again, so a dead USB session never leaves stale state behind. Only the delete
// command writes to the phone, and it refuses anything it cannot positively identify.
//
// Protocol:
//   info                                                  storage events
//   children <storage> <parent>                           entry events
//   thumb <id> <out>                                      thumb event
//   copy [--defer-list <file>] <destination> <root>...     listed, copied, skipped, failed, finished events
//   delete <id> <expected_size> <expected_name> <expected_mtime>   deleted event, or failed with nothing deleted
// A <root> is a folder path from the top of a storage, such as DCIM or DCIM/Camera.
// --defer-list names a file with one path per line, as in the path field of events. Those items
// are copied after every other item, so files that keep failing cannot starve the rest.
// A missing or unreadable list is ignored.
// Object ids may be reassigned between sessions, so delete must match size, name and mtime.

#include <libmtp.h>

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <sys/statvfs.h>
#include <sys/time.h>
#include <unistd.h>

enum {
    EXIT_DONE = 0,
    EXIT_NO_DEVICE = 2,
    EXIT_LOCKED = 3,
    EXIT_LOST = 4,
    EXIT_SOME_FAILED = 5,
    EXIT_DESTINATION = 6,
    EXIT_BUSY = 7,
    EXIT_USAGE = 64,
    EXIT_INTERNAL = 70,
};

enum {
    MAX_DEPTH = 32,
    LIST_TIMEOUT_SECONDS = 180,
    STALL_SECONDS = 120,
    MAX_CONSECUTIVE_FAILURES = 3,
    BUSY_DETAIL_SIZE = 1024,
};

// Keep in step with STORAGE_MARKER in src/main/disk-usage.ts.
#define STORAGE_MARKER ".phone-doctor-storage"

// A failed transfer where no problem with the Mac side could be found.
enum { TRANSFER_FAILED = -1 };

typedef struct {
    uint32_t id;
    uint64_t size;
    time_t mtime;
    int is_video;
    int deferred;
    char *path;
} item_t;

typedef struct {
    size_t copied, skipped, failed;
    int consecutive_failures;
} tally_t;

static item_t *items;
static size_t item_count, item_capacity;
static int listing_truncated;
static int storage_visible;
static unsigned int stall_seconds = STALL_SECONDS;
static FILE *events;
static const char *volatile part_in_progress;

static const char *const VIDEO_EXTENSIONS[] = {".mp4", ".mov", ".3gp", ".mkv", ".avi", ".webm"};

// --- JSON events ---------------------------------------------------------------

static void json_string(const char *text) {
    fputc('"', events);
    for (const unsigned char *c = (const unsigned char *)(text ? text : ""); *c != '\0'; c++) {
        if (*c == '"' || *c == '\\') {
            fprintf(events, "\\%c", *c);
        } else if (*c < 0x20) {
            fprintf(events, "\\u%04x", *c);
        } else {
            fputc(*c, events);
        }
    }
    fputc('"', events);
}

static void event_begin(const char *name) { fprintf(events, "{\"event\":\"%s\"", name); }

static void field_text(const char *key, const char *value) {
    fprintf(events, ",\"%s\":", key);
    json_string(value);
}

static void field_number(const char *key, unsigned long long value) { fprintf(events, ",\"%s\":%llu", key, value); }

static void event_end(void) {
    fputs("}\n", events);
    fflush(events);
}

static void emit_failed(const char *path, const char *reason) {
    event_begin("failed");
    field_text("path", path);
    field_text("reason", reason);
    event_end();
}

static void emit_id_failed(uint32_t id, const char *reason) {
    char text[16];
    snprintf(text, sizeof text, "%u", id);
    emit_failed(text, reason);
}

// libmtp prints device banners on stdout, so the protocol gets a private descriptor.
static void claim_stdout_for_events(void) {
    int fd = dup(STDOUT_FILENO);
    events = fd >= 0 ? fdopen(fd, "w") : NULL;
    if (events == NULL || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) exit(EXIT_INTERNAL);
}

// --- Watchdog ------------------------------------------------------------------

// A hung transfer is a phone that stopped answering. Only async-signal-safe calls here.
static void on_watchdog(int signal_number) {
    (void)signal_number;
    const char *part = part_in_progress;
    if (part != NULL) unlink(part);
    _exit(EXIT_LOST);
}

// --- Phone ---------------------------------------------------------------------

static int phone_attached(void) {
    LIBMTP_raw_device_t *raw = NULL;
    int count = 0;
    LIBMTP_error_number_t error = LIBMTP_Detect_Raw_Devices(&raw, &count);
    free(raw);
    return error == LIBMTP_ERROR_NONE && count > 0;
}

static int locked_or_lost(void) { return phone_attached() ? EXIT_LOCKED : EXIT_LOST; }

static int failed_or_lost(void) { return phone_attached() ? EXIT_SOME_FAILED : EXIT_LOST; }

static const char *first_error_text(LIBMTP_mtpdevice_t *device, const char *fallback) {
    LIBMTP_error_t *error = LIBMTP_Get_Errorstack(device);
    return error != NULL && error->error_text != NULL ? error->error_text : fallback;
}

static void trim_end(char *text) {
    size_t length = strlen(text);
    while (length > 0 && strchr(" \t\r\n", text[length - 1]) != NULL) text[--length] = '\0';
}

// libmtp only says why an open failed on stderr, so read it from there and pass it on.
static LIBMTP_mtpdevice_t *open_device(LIBMTP_raw_device_t *raw, char *reason, size_t reason_size) {
    reason[0] = '\0';
    FILE *capture = tmpfile();
    int original = capture != NULL ? dup(STDERR_FILENO) : -1;
    if (original < 0 || dup2(fileno(capture), STDERR_FILENO) < 0) return LIBMTP_Open_Raw_Device_Uncached(raw);
    LIBMTP_mtpdevice_t *device = LIBMTP_Open_Raw_Device_Uncached(raw);
    fflush(stderr);
    dup2(original, STDERR_FILENO);
    close(original);
    rewind(capture);
    size_t length = fread(reason, 1, reason_size - 1, capture);
    reason[length] = '\0';
    fclose(capture);
    fputs(reason, stderr);
    trim_end(reason);
    return device;
}

// The model comes with the device info read at open, so a locked phone gives it too.
static void emit_device(LIBMTP_mtpdevice_t *device) {
    char *model = LIBMTP_Get_Modelname(device);
    if (model != NULL && model[0] != '\0') {
        event_begin("device");
        field_text("model", model);
        event_end();
    }
    free(model);
}

static void emit_busy(const char *reason) {
    event_begin("busy");
    field_text("detail", reason[0] != '\0' ? reason : "unable to open the MTP device");
    event_end();
}

// --- Destination ---------------------------------------------------------------

static int is_directory(const char *path) {
    struct stat info;
    return stat(path, &info) == 0 && S_ISDIR(info.st_mode);
}

static int make_parents(const char *path) {
    char *copy = strdup(path);
    if (copy == NULL) abort();
    for (char *slash = strchr(copy + 1, '/'); slash != NULL; slash = strchr(slash + 1, '/')) {
        *slash = '\0';
        if (mkdir(copy, 0755) != 0 && errno != EEXIST && !is_directory(copy)) {
            int error = errno;
            free(copy);
            errno = error;
            return -1;
        }
        *slash = '/';
    }
    free(copy);
    return 0;
}

static int has_expected_size(const char *path, uint64_t size) {
    struct stat info;
    return stat(path, &info) == 0 && (uint64_t)info.st_size == size;
}

// Trouble with this one file's name, not with the destination as a whole.
static int is_name_error(int error) { return error == ENAMETOOLONG || error == EILSEQ || error == EINVAL; }

// libmtp returns a bare failure, but a write or open error on the Mac survives in errno.
static int is_destination_errno(int error) {
    return error == ENOSPC || error == EDQUOT || error == EACCES || error == EROFS;
}

// Returns the error that would stop this file from being stored, or 0.
static int probe_destination(const char *part, uint64_t size) {
    unlink(part);  // What the failed transfer wrote must not count against the free space.
    int fd = open(part, O_WRONLY | O_CREAT | O_TRUNC, 0644);
    if (fd < 0) return errno;
    close(fd);
    struct statvfs disk;
    int too_small = statvfs(part, &disk) == 0 && (uint64_t)disk.f_bavail * disk.f_frsize < size;
    unlink(part);
    return too_small ? ENOSPC : 0;
}

// --- Listing -------------------------------------------------------------------

static int is_video_name(const char *name) {
    const char *dot = strrchr(name, '.');
    if (dot == NULL) return 0;
    for (size_t i = 0; i < sizeof VIDEO_EXTENSIONS / sizeof *VIDEO_EXTENSIONS; i++) {
        if (strcasecmp(dot, VIDEO_EXTENSIONS[i]) == 0) return 1;
    }
    return 0;
}

// The phone controls these names, so never let one escape the destination folder.
static int is_safe_name(const char *name) {
    return name != NULL && name[0] != '\0' && name[0] != '.' && strchr(name, '/') == NULL;
}

static void add_item(const LIBMTP_file_t *file, const char *prefix) {
    if (item_count == item_capacity) {
        item_capacity = item_capacity ? item_capacity * 2 : 256;
        items = realloc(items, item_capacity * sizeof *items);
        if (items == NULL) abort();
    }
    item_t *item = &items[item_count++];
    item->id = file->item_id;
    item->size = file->filesize;
    item->mtime = file->modificationdate;
    item->is_video = is_video_name(file->filename);
    item->deferred = 0;
    if (asprintf(&item->path, "%s/%s", prefix, file->filename) < 0) abort();
}

static LIBMTP_file_t *list_folder(LIBMTP_mtpdevice_t *device, uint32_t storage, uint32_t parent) {
    alarm(LIST_TIMEOUT_SECONDS);
    return LIBMTP_Get_Files_And_Folders(device, storage, parent);
}

static void collect(LIBMTP_mtpdevice_t *device, uint32_t storage, uint32_t parent, const char *prefix, int depth) {
    LIBMTP_file_t *file = list_folder(device, storage, parent);
    while (file != NULL) {
        LIBMTP_file_t *next = file->next;
        if (is_safe_name(file->filename)) {
            if (file->filetype != LIBMTP_FILETYPE_FOLDER) {
                add_item(file, prefix);
            } else if (depth < MAX_DEPTH) {
                char *child;
                if (asprintf(&child, "%s/%s", prefix, file->filename) < 0) abort();
                collect(device, storage, file->item_id, child, depth + 1);
                free(child);
            } else {
                listing_truncated = 1;
            }
        }
        LIBMTP_destroy_file_t(file);
        file = next;
    }
}

// Finds a direct subfolder by name. Unsafe names never match.
static int find_folder(LIBMTP_mtpdevice_t *device, uint32_t storage, uint32_t parent, const char *name, uint32_t *id) {
    int found = 0;
    LIBMTP_file_t *file = list_folder(device, storage, parent);
    if (parent == LIBMTP_FILES_AND_FOLDERS_ROOT && file != NULL) storage_visible = 1;
    while (file != NULL) {
        LIBMTP_file_t *next = file->next;
        if (!found && file->filetype == LIBMTP_FILETYPE_FOLDER && is_safe_name(file->filename) &&
            strcmp(file->filename, name) == 0) {
            *id = file->item_id;
            found = 1;
        }
        LIBMTP_destroy_file_t(file);
        file = next;
    }
    return found;
}

// --- Storage folders -----------------------------------------------------------

// The phone controls the description, so keep only what is safe as one folder name.
static char *clean_description(const char *description) {
    if (description == NULL) return NULL;
    while (*description == ' ') description++;
    char *name = strdup(description);
    if (name == NULL) abort();
    for (char *c = name; *c != '\0'; c++) {
        if (*c == '/' || *c == ':' || (unsigned char)*c < 0x20) *c = '-';
    }
    trim_end(name);
    if (!is_safe_name(name)) {
        free(name);
        return NULL;
    }
    return name;
}

static int has_description(const LIBMTP_devicestorage_t *storage, const char *name) {
    char *other = clean_description(storage->StorageDescription);
    int same = other != NULL && strcmp(other, name) == 0;
    free(other);
    return same;
}

// The folder of one storage: its description, such as "Internal storage". The id stands in
// for a description that is missing or unsafe, and tells apart storages named alike.
static char *storage_folder(LIBMTP_mtpdevice_t *device, const LIBMTP_devicestorage_t *storage) {
    char *name = clean_description(storage->StorageDescription);
    if (name == NULL) {
        if (asprintf(&name, "%08x", storage->id) < 0) abort();
        return name;
    }
    int alike = 0;
    for (LIBMTP_devicestorage_t *other = device->storage; other != NULL; other = other->next) {
        alike += has_description(other, name);
    }
    if (alike > 1) {
        char *longer;
        if (asprintf(&longer, "%s (%08x)", name, storage->id) < 0) abort();
        free(name);
        name = longer;
    }
    return name;
}

// Earlier versions named the folder after the storage id. Keep those files under the new
// name, so that they are skipped and not copied a second time.
static void adopt_legacy_folder(const char *destination, uint32_t id, const char *name) {
    char *old_path;
    char *new_path;
    if (asprintf(&old_path, "%s/%08x", destination, id) < 0 || asprintf(&new_path, "%s/%s", destination, name) < 0) {
        abort();
    }
    struct stat info;
    if (strcmp(old_path, new_path) != 0 && is_directory(old_path) && lstat(new_path, &info) != 0) {
        (void)rename(old_path, new_path);
    }
    free(old_path);
    free(new_path);
}

static int storage_folder_exists(const char *destination, const char *name) {
    char *path;
    if (asprintf(&path, "%s/%s", destination, name) < 0) abort();
    int exists = is_directory(path);
    free(path);
    return exists;
}

// An empty file that tells the app which folders of the destination came from a phone.
static void mark_storage_folder(const char *destination, const char *name) {
    char *marker;
    if (asprintf(&marker, "%s/%s/" STORAGE_MARKER, destination, name) < 0) abort();
    if (make_parents(marker) == 0) {
        int file = open(marker, O_WRONLY | O_CREAT, 0644);
        if (file >= 0) close(file);
    }
    free(marker);
}

// Returns whether the root exists on this storage, adding its files if it does.
static int collect_root(LIBMTP_mtpdevice_t *device, uint32_t storage, const char *folder_name, const char *root) {
    char *segments = strdup(root);
    char *prefix = strdup(folder_name);
    if (segments == NULL || prefix == NULL) abort();
    uint32_t folder = LIBMTP_FILES_AND_FOLDERS_ROOT;
    int walked = 0, found = 1;
    char *cursor = NULL;
    for (char *name = strtok_r(segments, "/", &cursor); name != NULL && found; name = strtok_r(NULL, "/", &cursor)) {
        found = is_safe_name(name) && find_folder(device, storage, folder, name, &folder);
        if (found) {
            char *longer;
            if (asprintf(&longer, "%s/%s", prefix, name) < 0) abort();
            free(prefix);
            prefix = longer;
            walked = 1;
        }
    }
    found = found && walked;
    if (found) collect(device, storage, folder, prefix, 0);
    free(prefix);
    free(segments);
    return found;
}

// Marks the items listed in the defer file. Failing to read the file marks nothing.
static void mark_deferred(const char *list_path) {
    FILE *list = fopen(list_path, "r");
    if (list == NULL) return;
    char *line = NULL;
    size_t capacity = 0;
    ssize_t length;
    while ((length = getline(&line, &capacity, list)) >= 0) {
        while (length > 0 && (line[length - 1] == '\n' || line[length - 1] == '\r')) line[--length] = '\0';
        for (size_t i = 0; i < item_count; i++) {
            if (strcmp(items[i].path, line) == 0) items[i].deferred = 1;
        }
    }
    free(line);
    fclose(list);
}

// Photos before videos, so large videos cannot eat a short working window.
static int compare_items(const void *left, const void *right) {
    const item_t *a = left, *b = right;
    if (a->deferred != b->deferred) return a->deferred - b->deferred;
    if (a->is_video != b->is_video) return a->is_video - b->is_video;
    if (a->mtime != b->mtime) return a->mtime > b->mtime ? -1 : 1;
    return strcmp(a->path, b->path);
}

// --- Copy ----------------------------------------------------------------------

// The same phone path with another size is a different version: keep both on the Mac.
// Returns 0 when *target already holds this file or is free, -1 when it holds something else.
static int resolve_target(char **target, const item_t *item) {
    struct stat info;
    if (stat(*target, &info) != 0 || (uint64_t)info.st_size == item->size) return 0;
    char *original = *target;
    char *slash = strrchr(original, '/');
    char *dot = strrchr(slash ? slash : original, '.');
    int stem = (int)(dot ? (size_t)(dot - original) : strlen(original));
    if (asprintf(target, "%.*s-version-%lld%s", stem, original, (long long)item->mtime, dot ? dot : "") < 0) abort();
    free(original);
    return stat(*target, &info) != 0 || (uint64_t)info.st_size == item->size ? 0 : -1;
}

// The watchdog watches for a stall, so a large file may take as long as it keeps moving.
static int on_transfer_progress(uint64_t const sent, uint64_t const total, void const *const data) {
    (void)sent;
    (void)total;
    (void)data;
    alarm(stall_seconds);
    return 0;
}

// Returns 0 once the .part is complete, a local errno, or TRANSFER_FAILED.
static int receive_part(LIBMTP_mtpdevice_t *device, const item_t *item, const char *part) {
    errno = 0;
    int transfer_failed = LIBMTP_Get_File_To_File(device, item->id, part, on_transfer_progress, NULL) != 0;
    int transfer_errno = errno;
    if (!transfer_failed && has_expected_size(part, item->size)) return 0;
    if (transfer_failed && is_destination_errno(transfer_errno)) return transfer_errno;
    int problem = probe_destination(part, item->size);
    return problem != 0 ? problem : TRANSFER_FAILED;
}

// Returns 0 once the file is in place, a local errno, or TRANSFER_FAILED.
static int save_item(LIBMTP_mtpdevice_t *device, const item_t *item, const char *target) {
    char *part;
    if (asprintf(&part, "%s.part", target) < 0) abort();
    part_in_progress = part;
    int result = make_parents(target) == 0 ? receive_part(device, item, part) : errno;
    if (result == 0) {
        struct timeval times[2] = {{item->mtime, 0}, {item->mtime, 0}};
        utimes(part, times);
        if (rename(part, target) != 0) result = errno;
    }
    if (result != 0) unlink(part);
    part_in_progress = NULL;
    free(part);
    return result;
}

static int handle_failure(LIBMTP_mtpdevice_t *device, const char *path, int error, tally_t *tally) {
    if (error > 0 && !is_name_error(error)) {
        emit_failed(path, strerror(error));
        return EXIT_DESTINATION;
    }
    if (!phone_attached()) return EXIT_LOST;
    emit_failed(path, error > 0 ? strerror(error) : first_error_text(device, "transfer failed"));
    tally->failed++;
    LIBMTP_Clear_Errorstack(device);
    if (error > 0) return EXIT_DONE;  // A bad file name says nothing about the session.
    // USB can stay enumerated after the MTP session has died, so repeated failures count as lost.
    tally->consecutive_failures++;
    return tally->consecutive_failures >= MAX_CONSECUTIVE_FAILURES ? EXIT_LOST : EXIT_DONE;
}

static void emit_copied(size_t index, const char *path, uint64_t size) {
    event_begin("copied");
    field_number("index", index + 1);
    field_number("total", item_count);
    field_text("path", path);
    field_number("size", size);
    event_end();
}

static void emit_skipped(const char *path) {
    event_begin("skipped");
    field_text("path", path);
    event_end();
}

// Returns EXIT_DONE to carry on with the next file, or the exit code that ends the run.
static int copy_one(LIBMTP_mtpdevice_t *device, const char *destination, size_t index, tally_t *tally) {
    const item_t *item = &items[index];
    char *target;
    if (asprintf(&target, "%s/%s", destination, item->path) < 0) abort();
    int conflict = resolve_target(&target, item);
    const char *path = target + strlen(destination) + 1;
    int result = EXIT_DONE;
    alarm(stall_seconds);
    if (conflict != 0) {
        emit_failed(path, "a different file already has this name");
        tally->failed++;
    } else if (has_expected_size(target, item->size)) {
        tally->skipped++;
        emit_skipped(path);
    } else {
        int error = save_item(device, item, target);
        if (error == 0) {
            tally->copied++;
            tally->consecutive_failures = 0;
            emit_copied(index, path, item->size);
        } else {
            result = handle_failure(device, path, error, tally);
        }
    }
    free(target);
    return result;
}

static int copy_all(LIBMTP_mtpdevice_t *device, const char *destination, tally_t *tally) {
    for (size_t i = 0; i < item_count; i++) {
        int result = copy_one(device, destination, i, tally);
        if (result != EXIT_DONE) return result;
    }
    event_begin("finished");
    field_number("copied", tally->copied);
    field_number("skipped", tally->skipped);
    field_number("failed", tally->failed);
    event_end();
    return tally->failed ? EXIT_SOME_FAILED : EXIT_DONE;
}

// A listing cut short looks like a smaller gallery, so it must never count as finished.
static int report_incomplete_listing(LIBMTP_mtpdevice_t *device, tally_t *tally) {
    int stack_has_error = LIBMTP_Get_Errorstack(device) != NULL;
    if (!stack_has_error && !listing_truncated) return EXIT_DONE;
    if (stack_has_error && !phone_attached()) return EXIT_LOST;
    char *reason;
    if (asprintf(&reason, "listing incomplete: %s", first_error_text(device, "folders nested too deeply")) < 0) abort();
    emit_failed("", reason);
    free(reason);
    tally->failed++;
    LIBMTP_Clear_Errorstack(device);
    return EXIT_DONE;
}

// Marks in *missing the roots found on no storage.
static void collect_roots(LIBMTP_mtpdevice_t *device, const char *destination, char *const *roots, int root_count,
                          int *missing) {
    for (int i = 0; i < root_count; i++) missing[i] = 1;
    for (LIBMTP_devicestorage_t *storage = device->storage; storage != NULL; storage = storage->next) {
        char *name = storage_folder(device, storage);
        adopt_legacy_folder(destination, storage->id, name);
        // Listing a phone takes a while: mark a folder taken over before it, not after.
        if (storage_folder_exists(destination, name)) mark_storage_folder(destination, name);
        int found = 0;
        for (int i = 0; i < root_count; i++) {
            if (collect_root(device, storage->id, name, roots[i])) {
                missing[i] = 0;
                found = 1;
            }
        }
        if (found) mark_storage_folder(destination, name);
        free(name);
    }
}

static int is_safe_root(const char *root) {
    char *segments = strdup(root);
    if (segments == NULL) abort();
    int safe = 1, count = 0;
    char *cursor = NULL;
    for (char *name = strtok_r(segments, "/", &cursor); name != NULL; name = strtok_r(NULL, "/", &cursor)) {
        safe = safe && is_safe_name(name);
        count++;
    }
    free(segments);
    return safe && count > 0;
}

// A folder the phone does not have is no failure: the default list names folders only some
// phones have. A root that breaks the name rules is refused and does count.
static void report_missing_roots(char *const *roots, int root_count, const int *missing, tally_t *tally) {
    for (int i = 0; i < root_count; i++) {
        if (!missing[i]) continue;
        if (is_safe_root(roots[i])) {
            event_begin("missing");
            field_text("path", roots[i]);
            event_end();
        } else {
            emit_failed(roots[i], "folder name not allowed");
            tally->failed++;
        }
    }
}

static void emit_listed(void) {
    event_begin("listed");
    field_number("total", item_count);
    event_end();
}

// A locked phone shows nothing at all. One that shows its top level is unlocked, with nothing to copy.
static int finish_with_no_files(LIBMTP_mtpdevice_t *device) {
    if (!phone_attached()) return EXIT_LOST;
    if (!storage_visible) return EXIT_LOCKED;
    emit_listed();
    tally_t tally = {0, 0, 0, 0};
    int result = report_incomplete_listing(device, &tally);
    if (result != EXIT_DONE) return result;
    return copy_all(device, NULL, &tally);
}

static int run_copy(LIBMTP_mtpdevice_t *device, int argc, char **argv) {
    const char *defer_list = NULL;
    if (argc >= 4 && strcmp(argv[0], "--defer-list") == 0) {
        defer_list = argv[1];
        argv += 2;
        argc -= 2;
    }
    if (LIBMTP_Get_Storage(device, LIBMTP_STORAGE_SORTBY_NOTSORTED) != 0 || device->storage == NULL) {
        return locked_or_lost();
    }
    LIBMTP_Clear_Errorstack(device);
    char *const *roots = argv + 1;
    int root_count = argc - 1;
    int *missing = calloc((size_t)root_count, sizeof *missing);
    if (missing == NULL) abort();
    collect_roots(device, argv[0], roots, root_count, missing);
    if (item_count == 0) return finish_with_no_files(device);

    if (defer_list != NULL) mark_deferred(defer_list);
    qsort(items, item_count, sizeof *items, compare_items);
    emit_listed();
    tally_t tally = {0, 0, 0, 0};
    int result = report_incomplete_listing(device, &tally);
    if (result != EXIT_DONE) return result;
    report_missing_roots(roots, root_count, missing, &tally);
    return copy_all(device, argv[0], &tally);
}

// --- Other commands ------------------------------------------------------------

static int parse_number(const char *text, uint64_t max, uint64_t *value) {
    if (*text < '0' || *text > '9') return 0;
    char *end;
    errno = 0;
    unsigned long long parsed = strtoull(text, &end, 10);
    if (errno != 0 || *end != '\0' || parsed > max) return 0;
    *value = parsed;
    return 1;
}

static int run_info(LIBMTP_mtpdevice_t *device, int argc, char **argv) {
    (void)argc;
    (void)argv;
    if (LIBMTP_Get_Storage(device, LIBMTP_STORAGE_SORTBY_NOTSORTED) != 0 || device->storage == NULL) {
        return locked_or_lost();
    }
    for (LIBMTP_devicestorage_t *storage = device->storage; storage != NULL; storage = storage->next) {
        event_begin("storage");
        field_number("id", storage->id);
        field_text("description", storage->StorageDescription);
        field_number("capacity", storage->MaxCapacity);
        field_number("free", storage->FreeSpaceInBytes);
        event_end();
    }
    return EXIT_DONE;
}

static int run_children(LIBMTP_mtpdevice_t *device, int argc, char **argv) {
    (void)argc;
    uint64_t storage, parent;
    if (!parse_number(argv[0], UINT32_MAX, &storage) || !parse_number(argv[1], UINT32_MAX, &parent)) return EXIT_USAGE;
    LIBMTP_Clear_Errorstack(device);
    LIBMTP_file_t *file = LIBMTP_Get_Files_And_Folders(device, (uint32_t)storage, (uint32_t)parent);
    while (file != NULL) {
        LIBMTP_file_t *next = file->next;
        event_begin("entry");
        field_number("id", file->item_id);
        field_text("name", file->filename);
        fprintf(events, ",\"folder\":%s", file->filetype == LIBMTP_FILETYPE_FOLDER ? "true" : "false");
        field_number("size", file->filesize);
        fprintf(events, ",\"mtime\":%lld", (long long)file->modificationdate);
        event_end();
        LIBMTP_destroy_file_t(file);
        file = next;
    }
    if (LIBMTP_Get_Errorstack(device) == NULL) return EXIT_DONE;
    emit_failed(argv[1], first_error_text(device, "listing failed"));
    return failed_or_lost();
}

// Returns 0, or the errno that stopped the thumbnail from being stored.
static int write_thumbnail(const char *out, const unsigned char *data, size_t size) {
    char *part;
    if (asprintf(&part, "%s.part", out) < 0) abort();
    part_in_progress = part;
    int error = make_parents(out) != 0 ? errno : 0;
    FILE *file = error == 0 ? fopen(part, "wb") : NULL;
    if (error == 0 && file == NULL) error = errno;
    if (file != NULL) {
        if (fwrite(data, 1, size, file) != size) error = errno;
        if (fclose(file) != 0 && error == 0) error = errno;
    }
    if (error == 0 && rename(part, out) != 0) error = errno;
    if (error != 0) unlink(part);
    part_in_progress = NULL;
    free(part);
    return error;
}

static int run_thumb(LIBMTP_mtpdevice_t *device, int argc, char **argv) {
    (void)argc;
    uint64_t id;
    if (!parse_number(argv[0], UINT32_MAX, &id)) return EXIT_USAGE;
    unsigned char *data = NULL;
    unsigned int size = 0;
    if (LIBMTP_Get_Thumbnail(device, (uint32_t)id, &data, &size) != 0 || data == NULL || size == 0) {
        free(data);
        emit_id_failed((uint32_t)id, first_error_text(device, "no thumbnail"));
        return failed_or_lost();
    }
    int error = write_thumbnail(argv[1], data, size);
    free(data);
    if (error != 0) {
        emit_failed(argv[1], strerror(error));
        return EXIT_DESTINATION;
    }
    event_begin("thumb");
    field_number("id", id);
    event_end();
    return EXIT_DONE;
}

typedef struct {
    uint64_t size;
    const char *name;
    uint64_t mtime;
} expected_object_t;

// Returns NULL when the object may be deleted, otherwise why it may not.
static const char *delete_refusal(LIBMTP_mtpdevice_t *device, uint32_t id, const expected_object_t *expected) {
    LIBMTP_file_t *file = LIBMTP_Get_Filemetadata(device, id);
    if (file == NULL) return "object not found on the phone";
    const char *refusal = NULL;
    if (file->filetype == LIBMTP_FILETYPE_FOLDER) {
        refusal = "object is a folder";
    } else if (file->filesize != expected->size) {
        refusal = "size on the phone differs from the expected size";
    } else if (file->filename == NULL || strcmp(file->filename, expected->name) != 0) {
        refusal = "name on the phone differs from the expected name";
    } else if (file->modificationdate < 0 || (uint64_t)file->modificationdate != expected->mtime) {
        refusal = "modification time on the phone differs from the expected time";
    }
    LIBMTP_destroy_file_t(file);
    return refusal;
}

static int run_delete(LIBMTP_mtpdevice_t *device, int argc, char **argv) {
    (void)argc;
    uint64_t id;
    expected_object_t expected = {0, argv[2], 0};
    if (!parse_number(argv[0], UINT32_MAX, &id) || !parse_number(argv[1], UINT64_MAX, &expected.size) ||
        !parse_number(argv[3], INT64_MAX, &expected.mtime)) {
        return EXIT_USAGE;
    }
    const char *refusal = delete_refusal(device, (uint32_t)id, &expected);
    if (refusal != NULL) {
        emit_id_failed((uint32_t)id, refusal);
        return failed_or_lost();
    }
    if (LIBMTP_Delete_Object(device, (uint32_t)id) != 0) {
        emit_id_failed((uint32_t)id, first_error_text(device, "delete failed"));
        return failed_or_lost();
    }
    event_begin("deleted");
    field_number("id", id);
    event_end();
    return EXIT_DONE;
}

// --- Entry point ---------------------------------------------------------------

typedef struct {
    const char *name;
    int min_args, max_args;
    int (*run)(LIBMTP_mtpdevice_t *device, int argc, char **argv);
} command_t;

static const command_t COMMANDS[] = {
    {"info", 0, 0, run_info},     {"children", 2, 2, run_children}, {"thumb", 2, 2, run_thumb},
    {"copy", 2, INT32_MAX, run_copy}, {"delete", 4, 4, run_delete},
};

// Tests set this so a stall can be observed in a second instead of minutes.
static void read_stall_seconds(void) {
    const char *text = getenv("PHONE_DOCTOR_STALL_SECONDS");
    uint64_t seconds;
    if (text != NULL && parse_number(text, UINT32_MAX, &seconds) && seconds > 0) stall_seconds = (unsigned int)seconds;
}

static const command_t *find_command(int argc, char **argv) {
    if (argc < 2) return NULL;
    for (size_t i = 0; i < sizeof COMMANDS / sizeof *COMMANDS; i++) {
        const command_t *command = &COMMANDS[i];
        if (strcmp(argv[1], command->name) == 0 && argc - 2 >= command->min_args && argc - 2 <= command->max_args) {
            return command;
        }
    }
    return NULL;
}

int main(int argc, char **argv) {
    claim_stdout_for_events();
    const command_t *command = find_command(argc, argv);
    if (command == NULL) {
        fprintf(stderr,
                "Usage: %s info | children <storage> <parent> | thumb <id> <out> | "
                "copy [--defer-list <file>] <destination> <root>... | delete <id> <expected_size> <expected_name> <expected_mtime>\n",
                argv[0]);
        return EXIT_USAGE;
    }
    read_stall_seconds();
    signal(SIGALRM, on_watchdog);
    alarm(LIST_TIMEOUT_SECONDS);
    LIBMTP_Init();
    LIBMTP_raw_device_t *raw = NULL;
    int count = 0;
    if (LIBMTP_Detect_Raw_Devices(&raw, &count) != LIBMTP_ERROR_NONE || count == 0) return EXIT_NO_DEVICE;
    char reason[BUSY_DETAIL_SIZE];
    LIBMTP_mtpdevice_t *device = open_device(&raw[0], reason, sizeof reason);
    if (device == NULL) {
        emit_busy(reason);
        return EXIT_BUSY;
    }
    emit_device(device);
    int result = command->run(device, argc - 2, argv + 2);
    LIBMTP_Release_Device(device);
    free(raw);
    return result;
}
