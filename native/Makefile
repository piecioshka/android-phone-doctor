# The helper links the real libmtp for release and the fake one for tests.
# Both compile against the real header, so the fake cannot drift from its API.
ifneq ($(MAKECMDGOALS),clean)
ifneq ($(shell pkg-config --exists libmtp 2>/dev/null && echo yes),yes)
$(error libmtp not found through pkg-config. Install both with: brew install libmtp pkgconf)
endif
endif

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

$(BUILD)/phone-doctor-mtp-fake: $(SOURCE) $(FAKE) | $(BUILD)
	$(CC) $(CFLAGS) $(LIBMTP_CFLAGS) $(SOURCE) $(FAKE) -o $@

clean:
	rm -rf $(BUILD)
