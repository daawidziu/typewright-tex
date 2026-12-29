/*
 * Declares the system functions that TeX Live's programs call and WASI doesn't
 * have. The compiler includes this file in every source file, and compat.c
 * defines the functions.
 *
 * A WASI program can't start another one. In pdfTeX, that turns off \write18,
 * input from another program, and making missing fonts.
 */
#ifndef TYPEWRIGHT_COMPAT_H
#define TYPEWRIGHT_COMPAT_H

#include <stdio.h>
#include <sys/types.h>

#ifdef __cplusplus
extern "C" {
#endif

int system(const char *command);
FILE *popen(const char *command, const char *mode);
int pclose(FILE *stream);
int pipe(int fds[2]);
pid_t fork(void);
int execvp(const char *file, char *const argv[]);
pid_t waitpid(pid_t pid, int *status, int options);
pid_t wait(int *status);
int dup(int fd);
int dup2(int from, int to);
mode_t umask(mode_t mask);

#ifdef __cplusplus
}
#endif

#endif
