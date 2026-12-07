/*
 * Apex OS workday widget for any website.
 *
 *   <script src="https://YOUR-APEX-ADDRESS/embed.js" async></script>
 *
 * Adds a small see-through Apex frame in the bottom-right corner. Each visitor
 * signs in with their own Apex account the first time; the frame only shows
 * their workday time. Optional: data-position="bottom-left", data-width="280".
 */
(function () {
  var script = document.currentScript;
  if (!script || document.getElementById('apex-workday-widget')) return;
  var origin = new URL(script.src).origin;
  var width = Math.min(Math.max(parseInt(script.getAttribute('data-width'), 10) || 280, 180), 480);
  var left = script.getAttribute('data-position') === 'bottom-left';
  var frame = document.createElement('iframe');
  frame.id = 'apex-workday-widget';
  frame.src = origin + '/embed/workday';
  frame.title = 'Apex OS workday';
  frame.setAttribute('allowtransparency', 'true');
  frame.setAttribute('referrerpolicy', 'origin');
  frame.style.cssText = 'position:fixed;bottom:16px;' + (left ? 'left' : 'right') + ':16px;width:' + width + 'px;height:' +
    Math.round(width / 2) + 'px;border:0;background:transparent;color-scheme:normal;z-index:2147483000;';
  (document.body || document.documentElement).appendChild(frame);
})();
