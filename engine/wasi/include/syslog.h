/*
 * WASI has no system log. The SyncTeX library would write its errors there.
 */
#ifndef TYPEWRIGHT_SYSLOG_H
#define TYPEWRIGHT_SYSLOG_H

#include <stdarg.h>

#define LOG_ERR 3
#define LOG_WARNING 4
#define LOG_INFO 6
#define LOG_DEBUG 7
#define LOG_PID 0x01
#define LOG_PERROR 0x20
#define LOG_USER (1 << 3)

#ifdef __cplusplus
extern "C" {
#endif

void openlog(const char *ident, int option, int facility);
void syslog(int priority, const char *format, ...);
void vsyslog(int priority, const char *format, va_list arguments);
void closelog(void);

#ifdef __cplusplus
}
#endif

#endif
