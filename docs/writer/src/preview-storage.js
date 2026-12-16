/* A separate draft store: trying the preview never overwrites the original. */
(function () {
  "use strict";
  const original = window.WC.LS_KEY;
  const preview = "ai-writing-app:mobile-preview:v1";
  window.WC.VERSION = "3.4.1";
  window.WC.VERSION_CODE = 16;
  /* v3.4.1 — 새 글의 자료 서랍은 ★보관함에 남긴 자료만 싣는다(원래 화면은 그대로). */
  window.WC.SIMPLE_UI = true;
  window.WC.LS_KEY = preview;
  try {
    if (!localStorage.getItem(preview)) {
      const saved = localStorage.getItem(original);
      if (saved) localStorage.setItem(preview, saved);
    }
  } catch (_) { /* The app already handles unavailable browser storage. */ }
})();
