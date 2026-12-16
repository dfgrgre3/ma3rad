'use strict';
/* Guest ordering page for the cloud relay. Slug is the segment after
   /public/cloud-orders/ in the URL the branch shares with guests. */
(function () {
  var slug = decodeURIComponent((location.pathname.split('/public/cloud-orders/')[1] || '').split('/')[0]);
  var cart = {}; // menuItemId -> {item, quantity, modifierIds:Set}
  var menuData = null;
  var checkoutPayload = null;
  var checkoutIdempotencyKey = null;
  var submissionInFlight = false;
  var orderSubmitted = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return Number(n || 0).toFixed(2); }
  function unwrap(body) { return body && body.data ? body.data : body; }
  function makeIdempotencyKey() {
    if (!window.crypto || !window.crypto.getRandomValues) throw new Error('Secure randomness is unavailable');
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    var hex = '';
    for (var i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0');
    return 'checkout-' + hex;
  }

  function resetSubmissionState() {
    checkoutPayload = null;
    checkoutIdempotencyKey = null;
    submissionInFlight = false;
    orderSubmitted = false;
    document.querySelector('#form button[type="submit"]').disabled = false;
  }

  function renderMenu(menu) {
    menuData = menu;
    document.getElementById('title').textContent = menu.restaurantName || 'الطلب الأونلاين';
    document.getElementById('hours').textContent = menu.hours || '';
    var html = '';
    (menu.categories || []).forEach(function (cat) {
      html += '<h2 class="cat">' + esc(cat.name) + '</h2>';
      (cat.items || []).forEach(function (item) {
        var mods = '';
        (item.modifierGroups || []).forEach(function (g) {
          (g.modifiers || []).forEach(function (m) {
            mods += '<label><input type="checkbox" data-mod="' + esc(m.id) + '" data-item="' + esc(item.id) + '"> ' +
              esc(m.name) + ' (+' + money(m.price) + ')</label>';
          });
        });
        html += '<div class="item"><div><div class="name">' + esc(item.name) + '</div>' +
          (item.description ? '<div class="desc">' + esc(item.description) + '</div>' : '') +
          (mods ? '<div class="mods">' + mods + '</div>' : '') +
          '<div>' + money(item.price) + '</div></div>' +
          '<div class="qty"><button type="button" data-dec="' + esc(item.id) + '">−</button> ' +
          '<span id="q-' + esc(item.id) + '">0</span> ' +
          '<button type="button" data-inc="' + esc(item.id) + '">+</button></div></div>';
      });
    });
    document.getElementById('menu').innerHTML = html || '<p>المنيو فارغ حالياً.</p>';
    document.getElementById('form').classList.remove('hidden');

    var modeEl = document.getElementById('mode');
    modeEl.innerHTML = '';
    (menu.modes || []).forEach(function (m) {
      var opt = document.createElement('option');
      opt.value = m; opt.textContent = m === 'DELIVERY' ? 'توصيل' : 'استلام';
      modeEl.appendChild(opt);
    });
    var zoneEl = document.getElementById('zone');
    zoneEl.innerHTML = '';
    (menu.zones || []).forEach(function (z) {
      var opt = document.createElement('option');
      opt.value = z.name; opt.textContent = z.name + ' — رسوم ' + money(z.fee);
      zoneEl.appendChild(opt);
    });
    syncMode();
  }

  function findItem(id) {
    var found = null;
    (menuData.categories || []).forEach(function (c) {
      (c.items || []).forEach(function (i) { if (i.id === id) found = i; });
    });
    return found;
  }

  function setQty(id, delta) {
    var item = findItem(id);
    if (!item) return;
    var entry = cart[id] || { item: item, quantity: 0, modifierIds: {} };
    entry.quantity = Math.max(0, entry.quantity + delta);
    if (entry.quantity === 0) delete cart[id]; else cart[id] = entry;
    document.getElementById('q-' + id).textContent = cart[id] ? cart[id].quantity : 0;
    renderTotal();
  }

  function renderTotal() {
    var total = 0;
    Object.keys(cart).forEach(function (id) {
      var e = cart[id];
      var p = Number(e.item.price || 0);
      Object.keys(e.modifierIds).forEach(function (mid) {
        (e.item.modifierGroups || []).forEach(function (g) {
          (g.modifiers || []).forEach(function (m) { if (m.id === mid) p += Number(m.price || 0); });
        });
      });
      total += p * e.quantity;
    });
    document.getElementById('total').textContent = 'المجموع التقريبي: ' + money(total) +
      ' (السعر النهائي يُحسب عند تأكيد المطعم للطلب)';
  }

  function syncMode() {
    var del = document.getElementById('mode').value === 'DELIVERY';
    document.getElementById('deliveryBox').classList.toggle('hidden', !del);
  }

  document.addEventListener('click', function (ev) {
    var inc = ev.target.getAttribute && ev.target.getAttribute('data-inc');
    var dec = ev.target.getAttribute && ev.target.getAttribute('data-dec');
    if (inc) setQty(inc, 1);
    if (dec) setQty(dec, -1);
  });
  document.addEventListener('change', function (ev) {
    if (ev.target.id === 'mode') syncMode();
    var mid = ev.target.getAttribute && ev.target.getAttribute('data-mod');
    if (mid) {
      var itemId = ev.target.getAttribute('data-item');
      var entry = cart[itemId];
      if (entry) {
        if (ev.target.checked) entry.modifierIds[mid] = true; else delete entry.modifierIds[mid];
        renderTotal();
      }
    }
  });

  document.getElementById('form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (submissionInFlight || orderSubmitted) return;
    var msg = document.getElementById('msg');
    var items = Object.keys(cart).map(function (id) {
      return { menuItemId: id, quantity: cart[id].quantity, modifierIds: Object.keys(cart[id].modifierIds) };
    });
    if (!items.length) { msg.className = 'err'; msg.textContent = 'أضف صنفاً واحداً على الأقل.'; return; }
    var mode = document.getElementById('mode').value;
    var payload = {
      items: items, mode: mode,
      customerName: document.getElementById('customerName').value,
      phone: document.getElementById('phone').value,
      address: document.getElementById('address').value,
      zone: document.getElementById('zone').value || null,
      notes: document.getElementById('notes').value,
    };
    var serializedPayload = JSON.stringify(payload);
    try {
      if (checkoutPayload !== serializedPayload || !checkoutIdempotencyKey) {
        checkoutPayload = serializedPayload;
        checkoutIdempotencyKey = makeIdempotencyKey();
      }
    } catch (error) {
      msg.className = 'err';
      msg.textContent = 'تعذر تأمين الطلب على هذا الجهاز. يرجى تحديث الصفحة والمحاولة مجدداً.';
      return;
    }
    submissionInFlight = true;
    document.querySelector('#form button[type="submit"]').disabled = true;
    fetch('/api/v1/public/cloud-orders/' + encodeURIComponent(slug) + '/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': checkoutIdempotencyKey },
      body: serializedPayload,
    }).then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: unwrap(b) }; }); })
      .then(function (res) {
        submissionInFlight = false;
        if (!res.ok) {
          document.querySelector('#form button[type="submit"]').disabled = false;
          msg.className = 'err';
          msg.textContent = (res.body && res.body.error) || 'تعذر إرسال الطلب.';
          return;
        }
        orderSubmitted = true;
        msg.className = 'ok';
        msg.textContent = 'تم استلام طلبك (' + res.body.ref + ') — جارٍ إرساله إلى الفرع…';
        pollStatus(res.body.ref);
      }).catch(function () {
        submissionInFlight = false;
        document.querySelector('#form button[type="submit"]').disabled = false;
        msg.className = 'err';
        msg.textContent = 'تعذر الاتصال بالمطعم الآن.';
      });
  });

  function pollStatus(ref) {
    fetch('/api/v1/public/cloud-orders/' + encodeURIComponent(slug) + '/orders/' + encodeURIComponent(ref))
      .then(function (r) { return r.json(); }).then(function (b) {
        var d = unwrap(b);
        var msg = document.getElementById('msg');
        if (!d || !d.status) return;
        if (d.status === 'REJECTED') {
          msg.className = 'err';
          msg.textContent = 'لم يتم قبول الطلب: ' + ((d.result && d.result.error) || 'يرجى التواصل مع المطعم.');
          resetSubmissionState();
        } else if (d.status === 'CANCELLED') {
          msg.className = 'err';
          msg.textContent = 'تم إلغاء الطلب. يرجى التواصل مع المطعم إذا كنت بحاجة إلى مساعدة.';
          resetSubmissionState();
        } else if (d.status === 'COMPLETED') {
          msg.className = 'ok';
          msg.textContent = 'اكتمل طلبك برقم ' + ((d.result && d.result.branchRef) || ref) + ' — شكراً لك.';
          resetSubmissionState();
        } else {
          var messages = {
            RECEIVED: 'استلمنا طلبك، وجارٍ إرساله إلى الفرع…',
            SENT_TO_BRANCH: 'وصل طلبك إلى جهاز الفرع، وجارٍ مراجعته…',
            AWAITING_ACCEPTANCE: 'وصل طلبك للمطعم وينتظر قرار الموظف.',
            ACCEPTED: 'قبل المطعم طلبك.',
            PREPARING: 'المطعم يعمل على تجهيز طلبك.',
            READY: 'أصبح طلبك جاهزاً للاستلام أو التوصيل.',
          };
          msg.className = 'ok';
          msg.textContent = messages[d.status] || 'جارٍ تحديث حالة طلبك…';
          setTimeout(function () { pollStatus(ref); }, 5000);
        }
      }).catch(function () { setTimeout(function () { pollStatus(ref); }, 5000); });
  }

  if (!slug) {
    document.getElementById('menu').innerHTML = '<p class="err">رابط غير صالح.</p>';
    return;
  }
  fetch('/api/v1/public/cloud-orders/' + encodeURIComponent(slug) + '/menu')
    .then(function (r) { return r.json().then(function (b) { return { ok: r.ok, body: unwrap(b) }; }); })
    .then(function (res) {
      if (!res.ok || !res.body || !res.body.menu) {
        document.getElementById('menu').innerHTML = '<p class="err">المنيو غير متاح حالياً.</p>';
        return;
      }
      renderMenu(res.body.menu);
    }).catch(function () {
      document.getElementById('menu').innerHTML = '<p class="err">تعذر الاتصال بالمطعم الآن.</p>';
    });
})();
