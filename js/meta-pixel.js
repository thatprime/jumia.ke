/**
 * NDZAI FAMILY — Shared Meta Pixel (2294005824500868) + Server CAPI Deduplication
 */
(function () {
  var PIXEL_ID = '2294005824500868';

  if (!window.fbq) {
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return;
      n = f.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      if (!f._fbq) f._fbq = n;
      n.push = n;
      n.loaded = !0;
      n.version = '2.0';
      n.queue = [];
      t = b.createElement(e);
      t.async = !0;
      t.src = v;
      s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
  }

  window.fbq('init', PIXEL_ID);

  function getCookie(name) {
    var match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
    return match ? decodeURIComponent(match[2]) : '';
  }

  window.trackNdzaiEvent = function (eventName, customData, userData) {
    var eventId = 'ndz_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
    var params = customData || {};

    try {
      window.fbq('track', eventName, params, { eventID: eventId });
    } catch (e) {}

    try {
      fetch('/api/capi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_name: eventName,
          event_id: eventId,
          event_source_url: window.location.href,
          client_user_agent: navigator.userAgent,
          fbp: getCookie('_fbp'),
          fbc: getCookie('_fbc'),
          custom_data: params,
          user_data: userData || {}
        })
      }).catch(function () {});
    } catch (e) {}
  };

  // Fire PageView once per page load
  if (!window.__ndzaiPageViewFired) {
    window.__ndzaiPageViewFired = true;
    window.trackNdzaiEvent('PageView');
  }
})();
