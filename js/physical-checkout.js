/**
 * Shared fluid 2-step + in-site M-Pesa / Paystack checkout controller
 * for all physical product & combo checkout pages.
 */
window.initPhysicalCheckout = function (config) {
  var currencySymbol = config.currencySymbol || 'KSh';
  var currencyCode = config.currency || 'KES';

  function formatMoney(val) {
    return currencySymbol + ' ' + Number(val).toLocaleString('en-KE');
  }

  var itemPriceEl = document.getElementById('itemPrice');
  var origPriceEl = document.getElementById('origPrice');
  var savingsEl = document.getElementById('savingsAmount');
  var totalEl = document.getElementById('totalPrice');
  if (itemPriceEl) itemPriceEl.textContent = formatMoney(config.price);
  if (origPriceEl && config.originalPrice) origPriceEl.textContent = formatMoney(config.originalPrice);
  if (savingsEl && config.originalPrice) savingsEl.textContent = '- ' + formatMoney(config.originalPrice - config.price);
  if (totalEl) totalEl.textContent = formatMoney(config.price);

  function getDeliveryDate() {
    var d = new Date();
    d.setDate(d.getDate() + (config.deliveryDays || 2));
    var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return days[d.getDay()] + ', ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }

  var selectedPayment = 'mpesa';
  var completeBtn = document.getElementById('completeBtn');

  function updatePayButtonText() {
    if (!completeBtn) return;
    completeBtn.textContent = 'Pay ' + formatMoney(config.price) + ' Now';
  }

  document.querySelectorAll('.payment-option').forEach(function (opt) {
    opt.addEventListener('click', function () {
      document.querySelectorAll('.payment-option').forEach(function (el) {
        el.classList.remove('active');
      });
      opt.classList.add('active');
      var radio = opt.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      selectedPayment = opt.getAttribute('data-payment') || 'mpesa';
      updatePayButtonText();
    });
  });

  updatePayButtonText();

  var customerData = {
    name: '',
    phone: '',
    email: '',
    addressText: ''
  };

  var deliveryForm = document.getElementById('deliveryForm');
  if (deliveryForm) {
    deliveryForm.addEventListener('submit', function (e) {
      e.preventDefault();

      var name = (document.getElementById('recipientName') || {}).value || '';
      var phone = (document.getElementById('recipientMobile') || {}).value || '';
      var emailEl = document.getElementById('recipientEmail');
      var email = emailEl ? emailEl.value.trim() : '';
      var street = (document.getElementById('streetAddress') || {}).value || '';
      var area = (document.getElementById('area') || {}).value || '';
      var city = (document.getElementById('city') || {}).value || '';
      var state = (document.getElementById('state') || {}).value || '';

      customerData.name = name.trim();
      customerData.phone = phone.trim();
      customerData.email = email;

      var reviewEl = document.getElementById('reviewAddress');
      if (reviewEl) {
        reviewEl.innerHTML = '';
        var line1 = [street.trim(), area.trim()].filter(Boolean).join(', ');
        var line2 = [city.trim(), state.trim()].filter(Boolean).join(', ');
        if (line1) {
          reviewEl.appendChild(document.createTextNode(line1));
          reviewEl.appendChild(document.createElement('br'));
        }
        if (line2) {
          reviewEl.appendChild(document.createTextNode(line2));
          reviewEl.appendChild(document.createElement('br'));
        }
        var strong = document.createElement('strong');
        strong.textContent = customerData.name;
        reviewEl.appendChild(strong);
        reviewEl.appendChild(document.createTextNode(' \u2022 ' + customerData.phone));
        customerData.addressText = [line1, line2].filter(Boolean).join(', ');
      }

      var mpesaInput = document.getElementById('mpesaPhoneConfirm');
      if (mpesaInput && !mpesaInput.value) {
        mpesaInput.value = customerData.phone;
      }

      var deliveryDateEl = document.getElementById('deliveryDate');
      if (deliveryDateEl) {
        deliveryDateEl.textContent = 'Estimated Delivery: ' + getDeliveryDate();
      }

      document.getElementById('formSection').style.display = 'none';
      document.getElementById('orderReview').style.display = 'block';
      window.scrollTo(0, 0);

      if (typeof window.trackNdzaiEvent === 'function') {
        window.trackNdzaiEvent('InitiateCheckout', {
          value: Number(config.price) || 0,
          currency: currencyCode,
          content_name: config.itemName
        }, { email: customerData.email, phone: customerData.phone });
      }
    });
  }

  var editBtn = document.getElementById('editBtn');
  if (editBtn) {
    editBtn.addEventListener('click', function () {
      document.getElementById('orderReview').style.display = 'none';
      document.getElementById('formSection').style.display = 'block';
      window.scrollTo(0, 0);
    });
  }

  function showStatus(msg, isError) {
    var box = document.getElementById('paymentStatusBox');
    if (!box) return;
    box.style.display = 'block';
    box.style.background = isError ? '#fef2f2' : '#fffbeb';
    box.style.borderColor = isError ? '#fecaca' : '#fde68a';
    box.style.color = isError ? '#991b1b' : '#92400e';
    box.innerHTML = msg;
  }

  function showConfirmation(orderRef, paymentNote) {
    var refEl = document.getElementById('orderRef');
    var noteEl = document.getElementById('confirmationNote');
    if (refEl) refEl.textContent = orderRef;
    if (noteEl && paymentNote) noteEl.textContent = paymentNote;
    document.getElementById('orderReview').style.display = 'none';
    document.getElementById('confirmationBox').style.display = 'block';
    window.scrollTo(0, 0);
  }

  if (completeBtn) {
    completeBtn.addEventListener('click', function () {
      var payPhone = customerData.phone;

      if (!customerData.email) {
        showStatus('Please go back and enter your email address.', true);
        return;
      }

      completeBtn.disabled = true;
      completeBtn.textContent = 'Processing Payment...';

      window.launchNdzaiPaystack({
        amount: config.price,
        currency: currencyCode,
        email: customerData.email,
        phone: payPhone,
        name: customerData.name,
        itemName: config.itemName,
        paymentMethod: selectedPayment,
        extraFields: [
          { display_name: 'Delivery Address', variable_name: 'delivery_address', value: customerData.addressText }
        ],
        onMissingKey: function () {
          completeBtn.disabled = false;
          updatePayButtonText();
          showStatus(
            '<strong>Paystack key not connected yet:</strong> Paste your Paystack Public Key in <code>js/paystack-config.js</code> to activate live M-Pesa &amp; Card payments.',
            false
          );
        },
        onError: function (err) {
          completeBtn.disabled = false;
          updatePayButtonText();
          showStatus(err, true);
        },
        onSuccess: function (response) {
          if (config.deliveryUrl) {
            showConfirmation(
              response.reference,
              'Payment confirmed! Redirecting you to your order tracking page...'
            );
            setTimeout(function () {
              window.location.href = config.deliveryUrl;
            }, 1200);
            return;
          }
          showConfirmation(
            response.reference,
            'Payment received via Paystack (' + (selectedPayment === 'mpesa' ? 'M-Pesa ' + payPhone : 'Card / Bank') + '). Estimated delivery: ' + getDeliveryDate() + '.'
          );
        },
        onClose: function () {
          completeBtn.disabled = false;
          updatePayButtonText();
          showStatus('Payment window closed. You can click Pay again whenever you are ready.', false);
        }
      });
    });
  }
};
