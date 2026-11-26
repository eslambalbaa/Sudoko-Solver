CXX ?= g++
TARGET_BASE := backend/sudoku_solver
SRCS := backend/main.cpp
HEADERS := $(wildcard backend/*.hpp)

ifeq ($(OS),Windows_NT)
SHELL := cmd.exe
EXEEXT := .exe
IS_WINDOWS := 1
UNAME_S := Windows
UNAME_M :=
else
EXEEXT :=
IS_WINDOWS := 0
UNAME_S := $(shell uname -s)
UNAME_M := $(shell uname -m)
endif

TARGET := $(TARGET_BASE)$(EXEEXT)
CXX_VER := $(shell $(CXX) --version 2>&1)

ifeq ($(UNAME_S)-$(UNAME_M),Darwin-arm64)
ARCH_FLAGS := -mcpu=native
else
ARCH_FLAGS := -march=native
endif

ifneq (,$(findstring clang,$(CXX_VER))$(findstring Clang,$(CXX_VER)))
LTO_FLAGS := -flto
else
LTO_FLAGS := -flto -flto-partition=one
endif

CXXFLAGS := -std=c++20 -O3 $(ARCH_FLAGS) $(LTO_FLAGS) -funroll-loops -fomit-frame-pointer -Wall -Wextra -Ibackend -include format
LDFLAGS := -O3 $(ARCH_FLAGS) $(LTO_FLAGS)

.PHONY: all clean rebuild

all: $(TARGET)

$(TARGET): $(SRCS) $(HEADERS)
	$(CXX) $(CXXFLAGS) $(SRCS) -o $(TARGET) $(LDFLAGS)

clean:
ifeq ($(IS_WINDOWS),1)
	if exist "$(subst /,\,$(TARGET))" del /F /Q "$(subst /,\,$(TARGET))"
else
	rm -f $(TARGET)
endif

rebuild: clean all
