/*
 * WASI has no users. The xpdf library looks them up to read paths such as
 * ~name, and compat.c answers that nobody has that name.
 */
#ifndef TYPEWRIGHT_PWD_H
#define TYPEWRIGHT_PWD_H

#include <sys/types.h>

#ifdef __cplusplus
extern "C" {
#endif

struct passwd {
  char *pw_name;
  char *pw_passwd;
  uid_t pw_uid;
  gid_t pw_gid;
  char *pw_gecos;
  char *pw_dir;
  char *pw_shell;
};

struct passwd *getpwnam(const char *name);
struct passwd *getpwuid(uid_t uid);
uid_t getuid(void);

#ifdef __cplusplus
}
#endif

#endif
