# The helper links the real libmtp for release and the fake one for tests.
# Both compile against the real header, so the fake cannot drift from its API.
CC ?= cc
CFLAGS ?= -O2 -Wall -Wextra -Werror
LIBMTP_CFLAGS := $(shell pkg-config --cflags libmtp)
LIBMTP_LIBS := $(shell pkg-config --libs libmtp)
BUILD := build
SOURCE := mtp_helper.c
FAKE := test/fake_libmtp.c

.PHONY: all clean

all: $(BUILD)/phone-doctor-mtp

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/phone-doctor-mtp: $(SOURCE) | $(BUILD)
	$(CC) $(CFLAGS) $(LIBMTP_CFLAGS) $(SOURCE) $(LIBMTP_LIBS) -o $@

# The watchdog test must not wait ten minutes.
$(BUILD)/phone-doctor-mtp-fake: $(SOURCE) $(FAKE) | $(BUILD)
	$(CC) $(CFLAGS) -DFILE_TIMEOUT_SECONDS=1 $(LIBMTP_CFLAGS) $(SOURCE) $(FAKE) -o $@

clean:
	rm -rf $(BUILD)
