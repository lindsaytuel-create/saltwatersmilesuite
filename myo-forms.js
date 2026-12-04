/* Myofunctional therapy forms: Provider Referral & Diagnostic Confirmation
   (providers) and Request a Consultation (patients and families).

   Both send to our Google Apps Script web app, which runs in the
   myo@saltwatersmilesuite.com Google Workspace account (covered by a HIPAA
   business associate agreement with Google) and emails each submission, with
   any attachments and, for referrals, a PDF copy, to that inbox. The script
   lives in setup/, which is kept off the public site. Nothing from these forms
   is sent anywhere else, stored in the browser, or put in the page address.

   Until ENDPOINT is filled in, the pages stay in their offline mode: the
   referral form is print-only, and the consultation page asks people to call
   or email. */
(function () {
  // Web app URL from Apps Script: Deploy > Manage deployments > Web app
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbzrTyDSx8HHQ5QPbktDc1u6VMVjzOOJDKDzpQyIc4U5KHtn96owiCdLV0RzFeNZufvV/exec';

  var FORMS = {
    referralForm: {
      form: 'provider_referral',
      button: 'Send Referral',
      done: 'Thank you for referring your patient to Saltwater Smile Suite.',
      next: [
        'Your referral has been successfully submitted. Our team will review the information ' +
          'provided and coordinate the next steps for evaluation and treatment.',
        'We appreciate your collaboration in supporting our patients’ orofacial health and function.'
      ],
      idLabel: 'Referral ID'
    },
    consultForm: {
      form: 'consult',
      button: 'Send Request',
      done: 'Request sent. Thank you.',
      next: ['We will be in touch soon to schedule your consultation.'],
      idLabel: 'Reference'
    }
  };

  var MAX_FILES = 5;
  var MAX_BYTES = 10 * 1024 * 1024;        // per file
  var MAX_TOTAL = 20 * 1024 * 1024;        // all files, to fit in one email
  var ALLOWED = /^(image\/(jpeg|png)|application\/pdf)$/;
  var TIMEOUT_MS = 120000;                 // large uploads on slow connections
  var PHONE = '(503) 468-7006';
  var ICD = /^[A-Z][0-9][0-9A-Z](\.?[0-9A-Z]{1,4})?$/;
  var loadedAt = Date.now();               // the script rejects instant (bot) submissions

  // the referral form's conditional fields work in print-only mode too
  var referral = document.getElementById('referralForm');
  if (referral) enhanceReferral(referral);

  if (!ENDPOINT) return;

  // switch the page from offline mode to send mode
  document.querySelectorAll('[data-rf="online"]').forEach(function (el) { el.hidden = false; });
  document.querySelectorAll('[data-rf="offline"]').forEach(function (el) { el.hidden = true; });

  Object.keys(FORMS).forEach(function (id) {
    var form = document.getElementById(id);
    if (form) setUp(form, FORMS[id]);
  });

  /* ── Provider referral: conditional fields and checks ─────────────── */
  function enhanceReferral(form) {
    var rows = document.getElementById('rfDxRows');
    var addRow = document.getElementById('rfAddDx');
    var name = form.querySelector('[name="provider_name"]');
    var creds = form.querySelector('[name="provider_credentials"]');
    var signer = form.querySelector('[name="signer_name"]');
    var signerEdited = false;

    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function today() {
      var d = new Date();
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }
    function checked(selector) { return !!form.querySelector(selector + ':checked'); }
    function show(id, on) { var el = document.getElementById(id); if (el) el.hidden = !on; }

    // a field that is required only in some cases, with its * shown to match
    function requireWhen(id, on) {
      var el = document.getElementById(id);
      if (!el) return;
      el.required = on;
      var star = form.querySelector('[data-req-for="' + id + '"]');
      if (star) star.hidden = !on;
      var note = form.querySelector('[data-opt-for="' + id + '"]');
      if (note) note.hidden = on;
    }

    // "select at least one": the message shows on the group's first box
    function needOne(fieldName, message) {
      var boxes = form.querySelectorAll('[name="' + fieldName + '"]');
      if (!boxes.length) return;
      var any = Array.prototype.some.call(boxes, function (b) { return b.checked; });
      boxes[0].setCustomValidity(any ? '' : message);
    }

    function defaults() {
      form.querySelectorAll('input[data-today]').forEach(function (el) { if (!el.value) el.value = today(); });
      form.querySelectorAll('[name="patient_dob"], [name="dx_date"]').forEach(function (el) { el.max = today(); });
    }

    function prefillSigner() {
      if (signerEdited || !signer) return;
      var n = name.value.trim(), c = creds.value.trim();
      signer.value = n ? (c ? n + ', ' + c : n) : '';
    }

    function refresh() {
      var specialty = form.querySelector('[name="provider_specialty"]');
      show('rfSpecialtyOther', specialty && specialty.value === 'Other Healthcare Provider');

      var otherDx = checked('[data-rf-other-dx]');
      show('rfOtherDx', otherDx);
      var dxRows = rows.querySelectorAll('.rf-dx-row');
      dxRows.forEach(function (row, i) {
        var desc = row.querySelector('[name="other_dx_desc"]');
        var code = row.querySelector('[name="other_dx_code"]');
        var c = code.value.trim().toUpperCase().replace(/\s+/g, '');
        desc.required = otherDx && (i === 0 || !!c);
        code.setCustomValidity(otherDx && c && !ICD.test(c) ? 'Please check the ICD-10 code format (for example, Q38.1).' : '');
        row.querySelector('.rf-remove').hidden = dxRows.length < 2;
      });
      addRow.hidden = dxRows.length >= 10;

      show('rfOrthoStage', checked('[data-rf-ortho]'));
      show('rfTieTiming', checked('[data-rf-tie]'));

      requireWhen('r-details', checked('[data-rf-reason-other]'));
      requireWhen('f-notes', checked('[data-rf-finding-other]'));
      requireWhen('m-rationale', checked('[data-rf-therapy]') || checked('[data-rf-necessity]'));

      needOne('referral_reasons', 'Please select at least one reason for referral.');

      var phone = form.querySelector('[name="patient_phone"]');
      var email = form.querySelector('[name="patient_email"]');
      phone.setCustomValidity(!phone.value.trim() && !email.value.trim()
        ? 'Please enter a phone number or email for the patient or guardian.' : '');

      var npi = form.querySelector('[name="provider_npi"]');
      var digits = npi.value.replace(/[\s-]/g, '');
      npi.setCustomValidity(digits && !npiValid(digits) ? 'Please check the NPI. It should be the provider’s 10-digit individual NPI.' : '');
    }

    form.addEventListener('change', function (e) {
      var t = e.target;
      // "No confirmed diagnosis" and confirmed diagnoses can't both be checked
      if (t.name === 'diagnoses' && t.checked) {
        form.querySelectorAll('[name="diagnoses"]').forEach(function (box) {
          if (box !== t && (t.hasAttribute('data-rf-no-dx') || box.hasAttribute('data-rf-no-dx'))) box.checked = false;
        });
      }
      // either/or pairs (with or without orthodontics; necessity attested or not yet determined)
      var group = t.getAttribute && t.getAttribute('data-rf-exclusive');
      if (group && t.checked) {
        form.querySelectorAll('[data-rf-exclusive="' + group + '"]').forEach(function (box) { if (box !== t) box.checked = false; });
      }
      refresh();
    });
    form.addEventListener('input', function (e) {
      if (e.target === signer) signerEdited = signer.value.trim() !== '';
      if (e.target === name || e.target === creds) prefillSigner();
      refresh();
    });

    addRow.addEventListener('click', function () {
      var all = rows.querySelectorAll('.rf-dx-row');
      if (all.length >= 10) return;
      var row = all[0].cloneNode(true);
      row.querySelectorAll('input').forEach(function (input) { input.value = ''; input.setCustomValidity(''); });
      rows.appendChild(row);
      row.querySelector('input').focus();
      refresh();
    });
    rows.addEventListener('click', function (e) {
      var remove = e.target.closest('.rf-remove');
      if (!remove || rows.querySelectorAll('.rf-dx-row').length < 2) return;
      remove.closest('.rf-dx-row').remove();
      refresh();
    });

    form.addEventListener('reset', function () {
      // the browser clears the fields after this event, so tidy up just after
      setTimeout(function () {
        rows.querySelectorAll('.rf-dx-row').forEach(function (row, i) { if (i) row.remove(); });
        signerEdited = false;
        defaults();
        orthoPreset();
        refresh();
      }, 0);
    });

    // therapy-referrals.html?ortho: the link we give orthodontists starts
    // with Orthodontist and orthodontic support already chosen
    var orthoLink = /[?&]ortho\b/.test(window.location.search);
    function orthoPreset() {
      if (!orthoLink) return;
      var specialty = form.querySelector('[name="provider_specialty"]');
      if (specialty && !specialty.value) specialty.value = 'Orthodontist';
      var ortho = form.querySelector('[data-rf-ortho]');
      if (ortho) ortho.checked = true;
    }

    // a problem inside the optional section opens it, so the browser can point to it
    var more = document.getElementById('rfMore');
    var send = form.querySelector('button[type="submit"]');
    if (more && send) {
      send.addEventListener('click', function () {
        if (more.querySelector(':invalid')) more.open = true;
      });
    }

    // printed copies: let long answers grow instead of being cut off
    window.addEventListener('beforeprint', function () {
      form.querySelectorAll('textarea').forEach(function (ta) {
        ta.style.height = '';
        if (ta.value) ta.style.height = (ta.scrollHeight + 4) + 'px';
      });
    });
    window.addEventListener('afterprint', function () {
      form.querySelectorAll('textarea').forEach(function (ta) { ta.style.height = ''; });
    });

    defaults();
    orthoPreset();
    refresh();
  }

  // NPI check digit: Luhn formula over "80840" + the first nine digits
  function npiValid(npi) {
    if (!/^\d{10}$/.test(npi)) return false;
    var digits = ('80840' + npi.slice(0, 9)).split('').map(Number);
    var sum = 0;
    for (var i = digits.length - 1, double = true; i >= 0; i--, double = !double) {
      var x = digits[i];
      if (double) { x *= 2; if (x > 9) x -= 9; }
      sum += x;
    }
    return (10 - (sum % 10)) % 10 === Number(npi[9]);
  }

  /* ── Sending ───────────────────────────────────────────────────────── */
  function typeOf(file) {
    if (file.type) return file.type;
    if (/\.pdf$/i.test(file.name)) return 'application/pdf';
    if (/\.jpe?g$/i.test(file.name)) return 'image/jpeg';
    if (/\.png$/i.test(file.name)) return 'image/png';
    return '';
  }

  function fileProblem(files) {
    if (files.length > MAX_FILES) return 'Please choose up to ' + MAX_FILES + ' files.';
    for (var i = 0; i < files.length; i++) {
      if (!ALLOWED.test(typeOf(files[i]))) return '“' + files[i].name + '” isn’t a PDF, JPG or PNG file. Please remove it.';
      if (files[i].size > MAX_BYTES) return '“' + files[i].name + '” is over 10 MB. Please send a smaller file.';
    }
    var total = files.reduce(function (sum, f) { return sum + f.size; }, 0);
    if (total > MAX_TOTAL) return 'Together the files are over 20 MB. Please send fewer or smaller files.';
    return '';
  }

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve({ name: file.name, type: typeOf(file), data: String(reader.result).split(',')[1] || '' });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // Every named field in use. Groups of checkboxes and repeated rows are sent
  // as lists; fields inside hidden sections (not in use) are left out.
  function collect(form, cfg) {
    var data = { form: cfg.form };
    var count = {};
    Array.prototype.forEach.call(form.elements, function (el) { if (el.name) count[el.name] = (count[el.name] || 0) + 1; });
    Array.prototype.forEach.call(form.elements, function (el) {
      var key = el.name;
      if (!key || el.type === 'file' || el.disabled || el.closest('[hidden]')) return;
      var list = el.hasAttribute('data-list') || (el.type === 'checkbox' && count[key] > 1);
      if (!(key in data)) data[key] = list ? [] : '';
      if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) return;
      var value = el.value.trim();
      if (list) {
        if (value || el.hasAttribute('data-list')) data[key].push(value); // rows keep their positions
      } else if (value) {
        data[key] = data[key] ? data[key] + ', ' + value : value;
      }
    });
    return data;
  }

  function setUp(form, cfg) {
    var status = form.querySelector('.rf-status');
    var sendBtn = form.querySelector('button[type="submit"]');
    var fileInput = form.querySelector('input[type="file"]');
    var fileList = form.querySelector('.rf-files');
    var sending = false;

    // messages are added as plain text; the office number becomes a tap-to-call link
    function paragraph(text, title) {
      var p = document.createElement('p');
      if (title) {
        var strong = document.createElement('strong');
        strong.textContent = title;
        p.appendChild(strong);
        text = ' ' + text;
      }
      String(text).split(PHONE).forEach(function (part, i) {
        if (i) {
          var a = document.createElement('a');
          a.href = 'tel:+15034687006';
          a.textContent = PHONE;
          p.appendChild(a);
        }
        p.appendChild(document.createTextNode(part));
      });
      return p;
    }

    function show(kind, title, lines) {
      status.className = 't-sent rf-status' + (kind === 'error' ? ' rf-status--error' : '');
      status.innerHTML = '';
      [].concat(lines).forEach(function (line, i) { status.appendChild(paragraph(line, i === 0 ? title : '')); });
      status.hidden = false;
      status.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function chosenFiles() {
      return fileInput ? Array.prototype.slice.call(fileInput.files || []) : [];
    }

    function resetButton() {
      sendBtn.disabled = false;
      sendBtn.textContent = cfg.button;
    }

    if (fileInput) {
      fileInput.addEventListener('change', function () {
        var files = chosenFiles();
        fileList.innerHTML = '';
        files.forEach(function (f) {
          var li = document.createElement('li');
          li.textContent = f.name + ' (' + Math.max(1, Math.round(f.size / 1024)) + ' KB)';
          fileList.appendChild(li);
        });
        fileList.hidden = files.length === 0;
        var problem = fileProblem(files);
        if (problem) show('error', 'Check your files.', problem);
        else status.hidden = true;
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sending) return;

      var files = chosenFiles();
      var problem = fileProblem(files);
      if (problem) {
        show('error', 'Check your files.', problem);
        return;
      }

      var data = collect(form, cfg);
      data.elapsed = Date.now() - loadedAt;

      sending = true;
      sendBtn.disabled = true;
      sendBtn.textContent = files.length ? 'Uploading…' : 'Sending…';

      var controller = window.AbortController ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : 0;

      Promise.all(files.map(readFile))
        .then(function (encoded) {
          data.files = encoded;
          // plain text body, no cookies: a simple request straight to Apps Script
          return fetch(ENDPOINT, {
            method: 'POST',
            body: JSON.stringify(data),
            credentials: 'omit',
            signal: controller ? controller.signal : undefined
          });
        })
        .then(function (res) { return res.text(); })
        .then(function (text) {
          var reply = null;
          try { reply = JSON.parse(text); } catch (err) { /* not a reply from our script */ }

          if (reply && reply.result === 'success') {
            sendBtn.textContent = 'Sent';
            var lines = cfg.next.slice();
            if (reply.reference) {
              lines.push(cfg.idLabel + ': ' + reply.reference +
                (reply.submitted ? ' · Submitted ' + reply.submitted : '') + '. Please keep this for your records.');
            }
            show('ok', cfg.done, lines);
            return;
          }
          resetButton();
          show('error', 'Not sent.', reply && reply.message
            ? reply.message
            : 'Something went wrong on our end. Please try again, or call us at ' + PHONE + '.');
        })
        .catch(function (err) {
          resetButton();
          show('error', 'Not sent.', err && err.name === 'AbortError'
            ? 'This is taking too long. Please check your connection and try again, or call us at ' + PHONE + '.'
            : 'We couldn’t reach our office. Please check your connection and try again, or call us at ' + PHONE + '.');
        })
        .then(function () {
          clearTimeout(timer);
          sending = false;
        });
    });

    form.addEventListener('reset', function () {
      if (sending) return;
      status.hidden = true;
      resetButton();
      if (fileList) { fileList.innerHTML = ''; fileList.hidden = true; }
    });
  }
})();
