// Fake libmtp for testing mtp_helper.c: a small gallery and a phone that misbehaves on demand.
//
// Environment variables:
//   FAKE_NO_DEVICE          no phone is detected
//   FAKE_BUSY               opening fails; "silent" reports nothing, any other value reports on stderr
//   FAKE_NO_STORAGE         the phone is open but shows no storage
//   FAKE_EMPTY              every listing comes back empty
//   FAKE_NO_FILES           the top level is visible, but its folders are empty
//   FAKE_DIE_AFTER=N        the phone vanishes after N transfers
//   FAKE_DIE_DURING_LIST    the phone vanishes while the first folder is listed
//   FAKE_LIST_ERROR         listing succeeds but leaves an error on the libmtp stack
//   FAKE_STALE_ERROR        opening leaves an error on the libmtp stack
//   FAKE_DEEP               Pictures holds a chain of folders deeper than any sane limit
//   FAKE_ODD_NAMES          Pictures holds files with quotes, backslashes, controls and UTF-8
//   FAKE_HUGE               Pictures holds a file no disk can fit, and its transfer fails
//   FAKE_LONG_NAME          Pictures holds a file whose name only just fits, without room for ".part"
//   FAKE_DISK_FULL          a transfer writes a little, then fails with ENOSPC in errno
//   FAKE_FAIL_ID=N,M        the transfer of the listed objects fails, the phone stays
//   FAKE_ALL_FAIL           every transfer fails while the phone stays attached
//   FAKE_SHORT_ID=N         the transfer of object N reports success with too few bytes
//   FAKE_HANG_ID=N          the transfer of object N reports some progress, then never returns
//   FAKE_SLOW_ID=N          the transfer of object N keeps reporting progress for 2.5 s, then succeeds
//   FAKE_ATTEMPT_LOG=PATH   the id of every attempted transfer is appended to PATH
//   FAKE_NO_THUMB           the phone has no thumbnails
//   FAKE_DELETE_LOG=PATH    deleted object ids are appended to PATH
#include <libmtp.h>

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

enum { ROOT = LIBMTP_FILES_AND_FOLDERS_ROOT, FIRST_DEEP_ID = 1000, DEEP_LEVELS = 100 };

typedef struct {
    uint32_t parent;
    uint32_t id;
    const char *name;
    int folder;
    uint64_t size;
    time_t mtime;
} node_t;

static const node_t GALLERY[] = {
    {ROOT, 1, "DCIM", 1, 0, 0},
    {ROOT, 2, "Pictures", 1, 0, 0},
    {ROOT, 3, "Android", 1, 0, 0},
    {1, 10, "Camera", 1, 0, 0},
    {1, 11, ".thumbnails", 1, 0, 0},
    {1, 12, "..", 0, 5, 100},
    {1, 13, "bad/name.jpg", 0, 5, 100},
    {2, 20, "shot.png", 0, 6, 1000},
    {10, 30, "old.jpg", 0, 3, 500},
    {10, 31, "new.jpg", 0, 4, 3000},
    {10, 32, "newest.mp4", 0, 7, 9000},
    {3, 99, "MUST_NOT_COPY.jpg", 0, 1, 99999},
    {11, 98, "MUST_NOT_COPY_EITHER.jpg", 0, 1, 99999},
};

static const node_t ODD_NAMES[] = {
    {2, 40, "we\"ird\\name.jpg", 0, 2, 2000},
    {2, 41, "tab\there.jpg", 0, 2, 2001},
    {2, 42, "za\xc5\xbc\xc3\xb3\xc5\x82\xc4\x87.jpg", 0, 2, 2002},
};

static const node_t HUGE_FILE = {2, 50, "huge.jpg", 0, 1ULL << 60, 4000};

enum { LONG_NAME_LENGTH = 253, TICK_MICROSECONDS = 250000, SLOW_TICKS = 10, HANG_TICKS = 2 };

static int transfers_done;
static int vanished;
static LIBMTP_error_t list_error = {LIBMTP_ERROR_GENERAL, "listing cut short", NULL};
static LIBMTP_error_t *error_stack;

static int env_is_set(const char *name) { return getenv(name) != NULL; }

static int env_matches_id(const char *name, uint32_t id) {
    const char *value = getenv(name);
    while (value != NULL && *value != '\0') {
        char *end;
        if ((uint32_t)strtoul(value, &end, 10) == id) return 1;
        value = *end == ',' ? end + 1 : NULL;
    }
    return 0;
}

static int dead(void) {
    const char *limit = getenv("FAKE_DIE_AFTER");
    return vanished || (limit != NULL && transfers_done >= atoi(limit));
}

void LIBMTP_Init(void) {}

LIBMTP_error_number_t LIBMTP_Detect_Raw_Devices(LIBMTP_raw_device_t **raw, int *count) {
    *raw = NULL;
    *count = dead() || env_is_set("FAKE_NO_DEVICE") ? 0 : 1;
    if (*count == 0) return LIBMTP_ERROR_NO_DEVICE_ATTACHED;
    *raw = calloc(1, sizeof **raw);
    return LIBMTP_ERROR_NONE;
}

LIBMTP_mtpdevice_t *LIBMTP_Open_Raw_Device_Uncached(LIBMTP_raw_device_t *raw) {
    (void)raw;
    // The real library prints this on stdout, in the way of any protocol spoken there.
    printf("Device 0 (VID=04e8 and PID=6860) is a Samsung Galaxy models (MTP).\n");
    fflush(stdout);
    const char *busy = getenv("FAKE_BUSY");
    if (busy != NULL) {
        if (strcmp(busy, "silent") != 0) fprintf(stderr, "libusb_claim_interface() reports device is busy\n");
        return NULL;
    }
    if (env_is_set("FAKE_STALE_ERROR")) error_stack = &list_error;
    return calloc(1, sizeof(LIBMTP_mtpdevice_t));
}

// Silent unless a test asks for a model, so the event lists of other tests stay as they are.
char *LIBMTP_Get_Modelname(LIBMTP_mtpdevice_t *device) {
    (void)device;
    const char *model = getenv("FAKE_MODEL");
    return model == NULL ? NULL : strdup(model);
}

int LIBMTP_Get_Storage(LIBMTP_mtpdevice_t *device, int const sort) {
    (void)sort;
    if (env_is_set("FAKE_NO_STORAGE")) return 0;
    device->storage = calloc(1, sizeof(LIBMTP_devicestorage_t));
    device->storage->id = 0x10001;
    device->storage->MaxCapacity = 128000000000ULL;
    device->storage->FreeSpaceInBytes = 42000000000ULL;
    device->storage->StorageDescription = strdup("Internal \"shared\" storage");
    return 0;
}

static LIBMTP_file_t *to_file(const node_t *node, LIBMTP_file_t *next) {
    LIBMTP_file_t *file = calloc(1, sizeof *file);
    file->item_id = node->id;
    file->filename = strdup(node->name);
    file->filetype = node->folder ? LIBMTP_FILETYPE_FOLDER : LIBMTP_FILETYPE_JPEG;
    file->filesize = node->size;
    file->modificationdate = node->mtime;
    file->next = next;
    return file;
}

static LIBMTP_file_t *add_children(const node_t *nodes, size_t count, uint32_t parent, LIBMTP_file_t *list) {
    for (size_t i = 0; i < count; i++) {
        if (nodes[i].parent == parent) list = to_file(&nodes[i], list);
    }
    return list;
}

static LIBMTP_file_t *add_deep_chain(uint32_t parent, LIBMTP_file_t *list) {
    int starts_chain = parent == 2;
    int continues_chain = parent >= FIRST_DEEP_ID && parent < FIRST_DEEP_ID + DEEP_LEVELS;
    if (!starts_chain && !continues_chain) return list;
    node_t link = {parent, starts_chain ? FIRST_DEEP_ID : parent + 1, "deep", 1, 0, 0};
    return to_file(&link, list);
}

static LIBMTP_file_t *add_long_name(uint32_t parent, LIBMTP_file_t *list) {
    if (parent != 2) return list;
    char name[LONG_NAME_LENGTH + 1];
    memset(name, 'n', LONG_NAME_LENGTH);
    name[LONG_NAME_LENGTH] = '\0';
    node_t node = {2, 60, name, 0, 1, 5000};
    return to_file(&node, list);
}

LIBMTP_file_t *LIBMTP_Get_Files_And_Folders(LIBMTP_mtpdevice_t *device, uint32_t storage, uint32_t parent) {
    (void)device;
    (void)storage;
    if (env_is_set("FAKE_DIE_DURING_LIST")) {
        vanished = 1;
        error_stack = &list_error;
        return NULL;
    }
    if (env_is_set("FAKE_LIST_ERROR")) error_stack = &list_error;
    if (parent == 0) {
        // In MTP this asks for every object recursively; the helper must never send it.
        error_stack = &list_error;
        return NULL;
    }
    if (env_is_set("FAKE_EMPTY")) return NULL;
    if (env_is_set("FAKE_NO_FILES") && parent != ROOT) return NULL;
    LIBMTP_file_t *list = add_children(GALLERY, sizeof GALLERY / sizeof *GALLERY, parent, NULL);
    if (env_is_set("FAKE_ODD_NAMES")) list = add_children(ODD_NAMES, sizeof ODD_NAMES / sizeof *ODD_NAMES, parent, list);
    if (env_is_set("FAKE_DEEP")) list = add_deep_chain(parent, list);
    if (env_is_set("FAKE_LONG_NAME")) list = add_long_name(parent, list);
    if (env_is_set("FAKE_HUGE") && parent == HUGE_FILE.parent) list = to_file(&HUGE_FILE, list);
    return list;
}

static const node_t *find_node(uint32_t id) {
    for (size_t i = 0; i < sizeof GALLERY / sizeof *GALLERY; i++) {
        if (GALLERY[i].id == id) return &GALLERY[i];
    }
    for (size_t i = 0; i < sizeof ODD_NAMES / sizeof *ODD_NAMES; i++) {
        if (ODD_NAMES[i].id == id) return &ODD_NAMES[i];
    }
    return NULL;
}

// A phone-side failure leaves partial data behind and says nothing about the local disk.
static int fail_from_phone(const char *path) {
    FILE *out = fopen(path, "wb");
    if (out != NULL) fclose(out);
    errno = EIO;
    return -1;
}

// Fails like the real call: the open error stays in errno and nothing is left behind.
static int write_bytes(const char *path, uint64_t count) {
    FILE *out = fopen(path, "wb");
    if (out == NULL) return -1;
    for (uint64_t i = 0; i < count; i++) fputc('x', out);
    fclose(out);
    return 0;
}

static void log_id(const char *variable, uint32_t id) {
    const char *log = getenv(variable);
    if (log == NULL) return;
    FILE *out = fopen(log, "a");
    fprintf(out, "%u\n", id);
    fclose(out);
}

static void tick(LIBMTP_progressfunc_t progress, void const *const data, int ticks) {
    for (int i = 0; i < ticks; i++) {
        usleep(TICK_MICROSECONDS);
        if (progress != NULL) progress((uint64_t)i, (uint64_t)ticks, data);
    }
}

int LIBMTP_Get_File_To_File(LIBMTP_mtpdevice_t *device, uint32_t id, char const *const path,
                            LIBMTP_progressfunc_t progress, void const *const data) {
    (void)device;
    log_id("FAKE_ATTEMPT_LOG", id);
    if (dead() || id == HUGE_FILE.id || env_is_set("FAKE_ALL_FAIL")) return fail_from_phone(path);
    if (env_is_set("FAKE_DISK_FULL")) {
        write_bytes(path, 1);
        errno = ENOSPC;
        return -1;
    }
    if (env_matches_id("FAKE_HANG_ID", id)) {
        write_bytes(path, 1);
        tick(progress, data, HANG_TICKS);
        for (;;) pause();
    }
    if (env_matches_id("FAKE_FAIL_ID", id)) return fail_from_phone(path);
    if (env_matches_id("FAKE_SLOW_ID", id)) tick(progress, data, SLOW_TICKS);
    const node_t *node = find_node(id);
    uint64_t size = node != NULL ? node->size : 1;
    if (env_matches_id("FAKE_SHORT_ID", id)) size = 1;
    if (write_bytes(path, size) != 0) return -1;
    transfers_done++;
    return 0;
}

LIBMTP_file_t *LIBMTP_Get_Filemetadata(LIBMTP_mtpdevice_t *device, uint32_t const id) {
    (void)device;
    const node_t *node = find_node(id);
    return node != NULL ? to_file(node, NULL) : NULL;
}

int LIBMTP_Get_Thumbnail(LIBMTP_mtpdevice_t *device, uint32_t const id, unsigned char **data, unsigned int *size) {
    (void)device;
    (void)id;
    if (env_is_set("FAKE_NO_THUMB")) return -1;
    *data = (unsigned char *)strdup("thumb");
    *size = 5;
    return 0;
}

int LIBMTP_Delete_Object(LIBMTP_mtpdevice_t *device, uint32_t id) {
    (void)device;
    log_id("FAKE_DELETE_LOG", id);
    return 0;
}

void LIBMTP_destroy_file_t(LIBMTP_file_t *file) {
    free(file->filename);
    free(file);
}

void LIBMTP_Release_Device(LIBMTP_mtpdevice_t *device) { free(device); }

LIBMTP_error_t *LIBMTP_Get_Errorstack(LIBMTP_mtpdevice_t *device) {
    (void)device;
    return error_stack;
}

void LIBMTP_Clear_Errorstack(LIBMTP_mtpdevice_t *device) {
    (void)device;
    error_stack = NULL;
}
