/*
 * What pdfTeX does after an error in a PNG file.
 *
 * pdfTeX calls setjmp when it opens the file, and libpng jumps back there after
 * an error. By then, the function that called setjmp has often returned. A jump
 * into it happens to work in a normal program, but not in WebAssembly. So
 * libpng gets a function that does what pdfTeX does after the jump, in
 * pdftexdir/writepng.c.
 *
 * The linker calls this function instead of png_set_longjmp_fn.
 */
#include <setjmp.h>
#include <stddef.h>
#include <stdlib.h>

typedef void (*jump)(jmp_buf place, int value);

jmp_buf *__real_png_set_longjmp_fn(void *png, jump function, size_t size);
void pdftex_fail(const char *format, ...);

static void stop(jmp_buf place, int value) {
  (void)place;
  (void)value;
  pdftex_fail("libpng: internal error");
  abort();
}

jmp_buf *__wrap_png_set_longjmp_fn(void *png, jump function, size_t size) {
  (void)function;
  return __real_png_set_longjmp_fn(png, stop, size);
}
