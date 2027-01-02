/**
 * NDZAI FAMILY — Shared Paystack Configuration (M-Pesa & Card)
 * Replace PAYSTACK_PUBLIC_KEY with your live Paystack Public Key (pk_live_...)
 * or test key (pk_test_...) to activate instant in-site payments across ALL pages.
 */
window.NDZAI_PAYSTACK = {
  publicKey: 'pk_live_01344612f679b941d64fccde53676064279cebe6',
  brandName: 'NDZAI FAMILY',
  // Set splitCode ('SPL_...') OR subaccount ('ACCT_...') to route all sales to your Paystack split/subaccount
  splitCode: 'SPL_abyLotJvGh',
  subaccount: ''
};

(function ensurePaystackScript() {
  if (typeof window.PaystackPop !== 'undefined') return;
  if (document.querySelector('script[src*="js.paystack.co/v1/inline.js"]')) return;
  var s = document.createElement('script');
  s.src = 'https://js.paystack.co/v1/inline.js';
  s.async = true;
  document.head.appendChild(s);
})();

window.normalizeKenyaPhone = function (raw) {
  var digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 10) {
    return '+254' + digits.slice(1);
  }
  if (digits.startsWith('254') && digits.length >= 12) {
    return '+' + digits;
  }
  if (digits.startsWith('7') || digits.startsWith('1')) {
    return '+254' + digits;
  }
  return '+' + digits;
};

window.launchNdzaiPaystack = function (opts) {
  var key = (window.NDZAI_PAYSTACK && window.NDZAI_PAYSTACK.publicKey) || '';
  if (!key || key.indexOf('REPLACE_WITH') !== -1) {
    if (typeof opts.onMissingKey === 'function') {
      opts.onMissingKey();
    } else {
      alert('Paystack Public Key not configured yet. Add your key in js/paystack-config.js.');
    }
    return;
  }

  if (typeof window.PaystackPop === 'undefined') {
    if (typeof opts.onError === 'function') {
      opts.onError('Paystack payment library is still loading. Please try again in a moment.');
    }
    return;
  }

  var currency = opts.currency || 'KES';
  var phoneNormalized = window.normalizeKenyaPhone(opts.phone);
  var fallbackEmail = (phoneNormalized ? phoneNormalized.replace(/\+/g, '') : 'customer') + '@ndzaifamily.tech';
  var email = (opts.email && opts.email.trim()) ? opts.email.trim() : fallbackEmail;

  var channels = ['mobile_money', 'card', 'bank_transfer'];
  if (opts.paymentMethod === 'mpesa') {
    channels = ['mobile_money', 'card'];
  } else if (opts.paymentMethod === 'bank') {
    channels = ['card', 'bank_transfer', 'mobile_money'];
  }

  var ref = 'NDZAI-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);

  if (typeof window.trackNdzaiEvent === 'function') {
    window.trackNdzaiEvent('AddPaymentInfo', {
      value: Number(opts.amount) || 0,
      currency: currency,
      content_name: opts.itemName || 'Product'
    }, { email: email, phone: phoneNormalized || opts.phone || '' });
  }

  // Log payment attempt to server dashboard
  try {
    fetch('/api/attempts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reference: ref,
        itemName: opts.itemName || 'Product',
        amount: Number(opts.amount) || 0,
        currency: currency,
        customerName: opts.name || 'Customer',
        phone: phoneNormalized || opts.phone || '',
        email: email,
        paymentMethod: opts.paymentMethod || 'mpesa',
        sourcePage: window.location.pathname
      })
    }).catch(function () {});
  } catch (e) {}

  var setupConfig = {
    key: key,
    email: email,
    amount: Math.round(Number(opts.amount) * 100),
    currency: currency,
    ref: ref,
    channels: channels,
    metadata: {
      custom_fields: [
        { display_name: 'Customer Name', variable_name: 'customer_name', value: opts.name || '' },
        { display_name: 'M-Pesa / Phone', variable_name: 'phone', value: phoneNormalized || opts.phone || '' },
        { display_name: 'Product', variable_name: 'product', value: opts.itemName || '' }
      ].concat(opts.extraFields || [])
    },
    callback: function (response) {
      if (typeof window.trackNdzaiEvent === 'function') {
        window.trackNdzaiEvent('Purchase', {
          value: Number(opts.amount) || 0,
          currency: currency,
          content_name: opts.itemName || 'Product'
        }, { email: email, phone: phoneNormalized || opts.phone || '' });
      }
      try {
        fetch('/api/attempts/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: ref,
            paystackRef: response.reference,
            status: 'success'
          })
        }).catch(function () {});
      } catch (e) {}
      if (typeof opts.onSuccess === 'function') {
        opts.onSuccess(response, ref);
      }
    },
    onClose: function () {
      try {
        fetch('/api/attempts/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: ref,
            status: 'abandoned'
          })
        }).catch(function () {});
      } catch (e) {}
      if (typeof opts.onClose === 'function') {
        opts.onClose();
      }
    }
  };

  if (window.NDZAI_PAYSTACK && window.NDZAI_PAYSTACK.splitCode) {
    setupConfig.split_code = window.NDZAI_PAYSTACK.splitCode;
  } else if (window.NDZAI_PAYSTACK && window.NDZAI_PAYSTACK.subaccount) {
    setupConfig.subaccount = window.NDZAI_PAYSTACK.subaccount;
  }

  var handler = window.PaystackPop.setup(setupConfig);

  handler.openIframe();
};
