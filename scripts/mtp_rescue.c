// Copy photos and videos from an MTP phone, newest photos first.
//
// One-shot by design: it exits as soon as the phone disappears and the wrapper
// (rescue_photos.sh) starts it again, so a dead USB session never leaves stale
// state behind. Only reads from the phone; it never writes or deletes there.

#include <libmtp.h>

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>

enum { EXIT_DONE = 0, EXIT_NO_DEVICE = 2, EXIT_LOCKED = 3, EXIT_LOST = 4, EXIT_SOME_FAILED = 5 };
enum { MAX_DEPTH = 32, LIST_TIMEOUT_SECONDS = 180, FILE_TIMEOUT_SECONDS = 600 };

typedef struct {
    uint32_t id;
    uint64_t size;
    time_t mtime;
    int is_video;
    char *path;
} item_t;

static item_t *items;
static size_t item_count, item_capacity;

static const char *const ROOT_FOLDERS[] = {"DCIM", "Pictures"};
static const char *const VIDEO_EXTENSIONS[] = {".mp4", ".mov", ".3gp", ".mkv", ".avi", ".webm"};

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
    if (asprintf(&item->path, "%s/%s", prefix, file->filename) < 0) abort();
}

static void collect(LIBMTP_mtpdevice_t *device, uint32_t storage, uint32_t parent, const char *prefix, int depth) {
    LIBMTP_file_t *file = LIBMTP_Get_Files_And_Folders(device, storage, parent);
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
            }
        }
        LIBMTP_destroy_file_t(file);
        file = next;
    }
}

static int is_root_folder(const LIBMTP_file_t *file) {
    if (file->filetype != LIBMTP_FILETYPE_FOLDER || file->filename == NULL) return 0;
    for (size_t i = 0; i < sizeof ROOT_FOLDERS / sizeof *ROOT_FOLDERS; i++) {
        if (strcmp(file->filename, ROOT_FOLDERS[i]) == 0) return 1;
    }
    return 0;
}

static void collect_storage(LIBMTP_mtpdevice_t *device, uint32_t storage) {
    char base[16];
    snprintf(base, sizeof base, "%08x", storage);
    LIBMTP_file_t *file = LIBMTP_Get_Files_And_Folders(device, storage, LIBMTP_FILES_AND_FOLDERS_ROOT);
    while (file != NULL) {
        LIBMTP_file_t *next = file->next;
        if (is_root_folder(file)) {
            char *prefix;
            if (asprintf(&prefix, "%s/%s", base, file->filename) < 0) abort();
            collect(device, storage, file->item_id, prefix, 0);
            free(prefix);
        }
        LIBMTP_destroy_file_t(file);
        file = next;
    }
}

// Photos before videos, so large videos cannot eat a short working window.
static int compare_items(const void *left, const void *right) {
    const item_t *a = left, *b = right;
    if (a->is_video != b->is_video) return a->is_video - b->is_video;
    if (a->mtime != b->mtime) return a->mtime > b->mtime ? -1 : 1;
    return strcmp(a->path, b->path);
}

static int make_parents(const char *path) {
    char *copy = strdup(path);
    if (copy == NULL) abort();
    for (char *slash = strchr(copy + 1, '/'); slash != NULL; slash = strchr(slash + 1, '/')) {
        *slash = '\0';
        if (mkdir(copy, 0755) != 0 && errno != EEXIST) {
            free(copy);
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

// The same phone path with another size is a different version: keep both on the Mac.
static void resolve_conflict(char **target, const item_t *item) {
    struct stat info;
    if (stat(*target, &info) != 0 || (uint64_t)info.st_size == item->size) return;
    char *original = *target;
    char *slash = strrchr(original, '/');
    char *dot = strrchr(slash ? slash : original, '.');
    int stem = (int)(dot ? (size_t)(dot - original) : strlen(original));
    if (asprintf(target, "%.*s-version-%lld%s", stem, original, (long long)item->mtime, dot ? dot : "") < 0) abort();
    free(original);
}

static int phone_attached(void) {
    LIBMTP_raw_device_t *raw = NULL;
    int count = 0;
    LIBMTP_error_number_t error = LIBMTP_Detect_Raw_Devices(&raw, &count);
    free(raw);
    return error == LIBMTP_ERROR_NONE && count > 0;
}

static int copy_item(LIBMTP_mtpdevice_t *device, const item_t *item, const char *target) {
    char *part;
    if (asprintf(&part, "%s.part", target) < 0) abort();
    int ok = make_parents(target) == 0 && LIBMTP_Get_File_To_File(device, item->id, part, NULL, NULL) == 0 &&
             has_expected_size(part, item->size);
    if (ok) {
        struct timeval times[2] = {{item->mtime, 0}, {item->mtime, 0}};
        utimes(part, times);
        ok = rename(part, target) == 0;
    }
    if (!ok) unlink(part);
    free(part);
    return ok;
}

static int copy_all(LIBMTP_mtpdevice_t *device, const char *destination) {
    size_t copied = 0, skipped = 0, failed = 0;
    for (size_t i = 0; i < item_count; i++) {
        char *target;
        if (asprintf(&target, "%s/%s", destination, items[i].path) < 0) abort();
        resolve_conflict(&target, &items[i]);
        if (has_expected_size(target, items[i].size)) {
            skipped++;
        } else {
            alarm(FILE_TIMEOUT_SECONDS);
            if (copy_item(device, &items[i], target)) {
                copied++;
                printf("[%zu/%zu] %s\n", i + 1, item_count, items[i].path);
                fflush(stdout);
            } else {
                failed++;
                printf("[%zu/%zu] ERROR: %s\n", i + 1, item_count, items[i].path);
                fflush(stdout);
                if (!phone_attached()) {
                    free(target);
                    printf("The phone disappeared. Copied now: %zu, already copied: %zu\n", copied, skipped);
                    return EXIT_LOST;
                }
                LIBMTP_Clear_Errorstack(device);
            }
        }
        free(target);
    }
    printf("Pass finished. Copied: %zu, already copied: %zu, errors: %zu\n", copied, skipped, failed);
    return failed ? EXIT_SOME_FAILED : EXIT_DONE;
}

static int rescue(LIBMTP_mtpdevice_t *device, const char *destination) {
    alarm(LIST_TIMEOUT_SECONDS);
    if (LIBMTP_Get_Storage(device, LIBMTP_STORAGE_SORTBY_NOTSORTED) != 0 || device->storage == NULL) return EXIT_LOCKED;
    for (LIBMTP_devicestorage_t *storage = device->storage; storage != NULL; storage = storage->next) {
        collect_storage(device, storage->id);
    }
    if (item_count == 0) return EXIT_LOCKED;

    // A listing cut short looks like a smaller gallery, so it must never count as finished.
    int listing_failed = LIBMTP_Get_Errorstack(device) != NULL;
    LIBMTP_Clear_Errorstack(device);
    qsort(items, item_count, sizeof *items, compare_items);
    printf("On the phone: %zu files\n", item_count);
    fflush(stdout);
    int result = copy_all(device, destination);
    return result == EXIT_DONE && listing_failed ? EXIT_SOME_FAILED : result;
}

int main(int argc, char **argv) {
    if (argc != 2) {
        fprintf(stderr, "Usage: %s <destination>\n", argv[0]);
        return 64;
    }
    LIBMTP_Init();
    LIBMTP_raw_device_t *raw = NULL;
    int count = 0;
    if (LIBMTP_Detect_Raw_Devices(&raw, &count) != LIBMTP_ERROR_NONE || count == 0) return EXIT_NO_DEVICE;
    LIBMTP_mtpdevice_t *device = LIBMTP_Open_Raw_Device_Uncached(&raw[0]);
    if (device == NULL) return EXIT_LOCKED;
    int result = rescue(device, argv[1]);
    LIBMTP_Release_Device(device);
    free(raw);
    return result;
}
