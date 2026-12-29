/*
 * WASI has no processes to wait for. kpathsea includes this file anyway.
 */
#ifndef TYPEWRIGHT_SYS_WAIT_H
#define TYPEWRIGHT_SYS_WAIT_H

#include <sys/types.h>

#define WNOHANG 1
#define WUNTRACED 2

#define WIFEXITED(status) (((status) & 0x7f) == 0)
#define WEXITSTATUS(status) (((status) >> 8) & 0xff)
#define WIFSIGNALED(status) 0
#define WTERMSIG(status) 0
#define WIFSTOPPED(status) 0
#define WSTOPSIG(status) 0

#endif
