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
  var mpesaBox = document.getElementById('mpesaQuickBox');
  var completeBtn = document.getElementById('completeBtn');

  function updatePayButtonText() {
    if (!completeBtn) return;
    if (selectedPayment === 'mpesa') {
      completeBtn.textContent = 'Pay ' + formatMoney(config.price) + ' with M-Pesa';
    } else if (selectedPayment === 'bank') {
      completeBtn.textContent = 'Pay ' + formatMoney(config.price) + ' with Card / Bank';
    } else {
      completeBtn.textContent = 'Confirm Pay on Delivery Order';
    }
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
      if (mpesaBox) {
        mpesaBox.style.display = selectedPayment === 'mpesa' ? 'block' : 'none';
      }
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
      var mpesaInput = document.getElementById('mpesaPhoneConfirm');
      var payPhone = (mpesaInput && mpesaInput.value.trim()) ? mpesaInput.value.trim() : customerData.phone;

      if (selectedPayment === 'pod') {
        var podRef = 'NDZAI-POD-' + Math.floor(100000 + Math.random() * 900000);
        showConfirmation(
          podRef,
          'Pay on Delivery confirmed for ' + customerData.name + ' (' + payPhone + '). Our courier will call before delivery on ' + getDeliveryDate() + '.'
        );
        return;
      }

      if (selectedPayment === 'mpesa' && !payPhone) {
        showStatus('Please enter your M-Pesa phone number (e.g. 0712 345 678) to receive the STK Push.', true);
        if (mpesaInput) mpesaInput.focus();
        return;
      }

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
          showStatus(
            '<strong>Paystack key not connected yet:</strong> Paste your Paystack Public Key in <code>js/paystack-config.js</code> to activate live M-Pesa &amp; Card payments.',
            false
          );
        },
        onError: function (err) {
          showStatus(err, true);
        },
        onSuccess: function (response) {
          showConfirmation(
            response.reference,
            'Payment received via Paystack (' + (selectedPayment === 'mpesa' ? 'M-Pesa ' + payPhone : 'Card / Bank') + '). Estimated delivery: ' + getDeliveryDate() + '.'
          );
        },
        onClose: function () {
          showStatus('Payment window closed. You can click Pay again whenever you are ready.', false);
        }
      });
    });
  }
};
