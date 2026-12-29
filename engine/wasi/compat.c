/*
 * Most functions here fail as the real ones do when they can't do their work,
 * so the programs handle it with the code that they already have.
 */
#include <errno.h>
#include <pwd.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <syslog.h>
#include <unistd.h>

#include "compat.h"

int system(const char *command) {
  /* Without a command, the caller asks whether there is a shell. */
  if (command == NULL) return 0;
  errno = ENOSYS;
  return -1;
}

FILE *popen(const char *command, const char *mode) {
  (void)command;
  (void)mode;
  errno = ENOSYS;
  return NULL;
}

int pclose(FILE *stream) {
  (void)stream;
  errno = ECHILD;
  return -1;
}

int pipe(int fds[2]) {
  (void)fds;
  errno = ENOSYS;
  return -1;
}

pid_t fork(void) {
  errno = ENOSYS;
  return -1;
}

int execvp(const char *file, char *const argv[]) {
  (void)file;
  (void)argv;
  errno = ENOSYS;
  return -1;
}

pid_t waitpid(pid_t pid, int *status, int options) {
  (void)pid;
  (void)status;
  (void)options;
  errno = ECHILD;
  return -1;
}

pid_t wait(int *status) {
  (void)status;
  errno = ECHILD;
  return -1;
}

int dup(int fd) {
  (void)fd;
  errno = ENOSYS;
  return -1;
}

int dup2(int from, int to) {
  (void)from;
  (void)to;
  errno = ENOSYS;
  return -1;
}

mode_t umask(mode_t mask) {
  (void)mask;
  return 022;
}

struct passwd *getpwnam(const char *name) {
  (void)name;
  return NULL;
}

struct passwd *getpwuid(uid_t uid) {
  (void)uid;
  return NULL;
}

uid_t getuid(void) {
  return 0;
}

void openlog(const char *ident, int option, int facility) {
  (void)ident;
  (void)option;
  (void)facility;
}

void syslog(int priority, const char *format, ...) {
  (void)priority;
  (void)format;
}

void vsyslog(int priority, const char *format, va_list arguments) {
  (void)priority;
  (void)format;
  (void)arguments;
}

void closelog(void) {}

/*
 * WASI has no permissions, so every file looks as if nobody may read or run it.
 * pdfTeX then doesn't find its own program in PATH. The linker calls this
 * function instead of stat.
 */
int __real_stat(const char *path, struct stat *status);

int __wrap_stat(const char *path, struct stat *status) {
  int result = __real_stat(path, status);
  if (result == 0) status->st_mode |= 0755;
  return result;
}

/*
 * WASI doesn't tell a program in which folder it starts. Without this function,
 * dev/plot.tex in a project would be the same file as /dev/plot.tex.
 */
__attribute__((constructor)) static void enter_working_folder(void) {
  const char *folder = getenv("PWD");
  if (folder) chdir(folder);
}
