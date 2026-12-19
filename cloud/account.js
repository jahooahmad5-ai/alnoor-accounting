'use strict';
// المزامنة — بطاقة السحابة بالإعدادات: الدخول، إنشاء/فتح شركة، والرجوع لجهاز المدير (جزء من Cloud، القلب بـ cloud/sync.js)
Object.assign(Cloud, (() => {
  const I = Cloud._in, { st, SKEY, saveSt, cfg, configured, pending, http, setSession, markAllDirty, recs, sync, ownerHere, openCompany, safeLogout, logout, ago } = I;

  /* ---------- واجهة الإعدادات ---------- */
  function card(el, opt = {}) {
    if (!el) return;
    const rerender = () => card(el, opt);
    const wrap = html => { el.innerHTML = `<h3>☁️ المزامنة السحابية</h3>${html}`; };

    if (!configured()) {
      wrap(`<p class="muted">اربط التطبيق بمشروعك على Supabase لتصل لبياناتك من أي جهاز. انسخ القيمتين من: Project Settings ← API (أو Data API / API Keys).</p>
        ${fields([{ k: 'url', l: 'Project URL (رابط المشروع)', ph: 'https://xxxx.supabase.co', full: 1 }, { k: 'key', l: 'المفتاح العام (anon / publishable key)', full: 1 }], { url: st.url, key: st.key })}
        <div class="form-actions"><button class="btn pri" id="cSave">حفظ الربط</button></div>`);
      $('#cSave', el).onclick = () => {
        const url = $('[name=url]', el).value.trim(), key = $('[name=key]', el).value.trim();
        if (!/^https?:\/\/.+/.test(url) || key.length < 20) return toast('تأكد من الرابط والمفتاح', 1);
        st.url = url; st.key = key; saveSt(); rerender();
      };
      return;
    }

    if (!st.session) {
      wrap(`<p class="muted">سجّل الدخول أو أنشئ حساباً جديداً. كل الأجهزة التي تدخل بنفس الحساب ترى نفس البيانات.</p>
        ${fields([{ k: 'email', l: 'الإيميل', t: 'email' }, { k: 'password', l: 'كلمة السر (6 أحرف على الأقل)', t: 'password' }])}
        <div class="form-actions"><button class="btn pri" id="cIn">دخول</button><button class="btn" id="cUp">إنشاء حساب جديد</button><button class="btn" id="cReset">تغيير رابط المشروع</button></div>`);
      const creds = () => ({ email: $('[name=email]', el).value.trim(), password: $('[name=password]', el).value });
      const run = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message, 1); } btn.disabled = false; };
      $('#cIn', el).onclick = e => run(e.target, async () => {
        const c = creds(); await http('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify(c) }, false).then(setSession);
        toast('تم تسجيل الدخول');
        // الشركة لسا محفوظة عالموبايل: منتأكد مين صاحبها (إذا المدير دخل بموبايل كان عليه نقطة بيع ← بيرجع دفتر كامل)
        if (st.company) {
          const l = await http('/rest/v1/companies?select=id,name,owner&id=eq.' + encodeURIComponent(st.company));
          if (!l || !l.length) Object.assign(st, { company: null, companyName: null, paidUntil: null, admin: false, owner: false, lastPull: null, coll: null, collSig: '', seen: {}, mine: {}, force: {}, seenInit: 0 });
          else st.owner = l[0].owner === st.session.uid;
          saveSt();
          if (st.owner) { ownerHere(); return; }
        }
        rerender();
      });
      // شاشة القفل: «حساب جديد» لمحل جديد (بياخد شهر تجربة من السيرفر)
      if (opt.gate) { $('#cReset', el).remove(); $('#cUp', el).textContent = '🆕 محل جديد؟ أنشئ حساباً (تجربة مجانية لمدة شهر)'; }
      $('#cUp', el).onclick = e => run(e.target, async () => {
        const c = creds(); if (c.password.length < 6) throw new Error('كلمة السر قصيرة (6 أحرف على الأقل)');
        const j = await http('/auth/v1/signup', { method: 'POST', body: JSON.stringify(c) }, false);
        if (j && j.access_token) { setSession(j); toast('تم إنشاء الحساب'); rerender(); }
        else toast('تم إنشاء الحساب ✓ افتح بريدك واضغط رابط التأكيد، ثم اضغط «دخول»');
      });
      if (!opt.gate) $('#cReset', el).onclick = () => { st.url = ''; st.key = ''; saveSt(); rerender(); };
      return;
    }

    if (!st.company) {
      const gate = !!opt.gate;
      wrap(`<p>مسجّل باسم: <b>${esc(st.session.email || '')}</b></p><div id="cList" class="muted">جاري تحميل الشركات…</div>
        <div id="cNewBox"${gate ? ' hidden' : ''}><hr style="border:0;border-top:1px solid var(--line);margin:14px 0">
        <p><b>${gate ? '🆕 محل جديد — جرّب البرنامج مجاناً لمدة شهر' : 'شركة جديدة على السحابة'}</b>${gate ? '' : ' — سيتم رفع بياناتك الموجودة على هذا الجهاز إليها.'}</p>
        ${fields([{ k: 'cname', l: gate ? 'اسم محلك' : 'اسم الشركة', full: 1 }], { cname: gate ? '' : db.settings.company })}
        <div class="form-actions"><button class="btn pri" id="cNew">${gate ? 'ابدأ التجربة' : 'إنشاء ورفع بياناتي'}</button></div></div>
        <div class="form-actions"><button class="btn" id="cOut">تسجيل الخروج</button></div>`);
      $('#cOut', el).onclick = async () => { if (await safeLogout()) { if (/^#\/(pos|sellersetup)/.test(location.hash)) route(); else rerender(); } };
      $('#cNew', el).onclick = async e => {
        const name = $('[name=cname]', el).value.trim() || (gate ? '' : 'شركتي');
        if (!name) return toast('اكتب اسم محلك', 1);
        e.target.disabled = true;
        try {
          const id = crypto.randomUUID();
          await http('/rest/v1/companies', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ id, name }) });
          // محل جديد بيبلّش فاضي: ولا شي من بيانات محل تاني كان على هالموبايل بيرتفع لعنده
          // (تسجيل الخروج ما بيمسح الموبايل) — وبنحفظ نسخة «قبل آخر رجوع» احتياط
          if (gate) { if (typeof snapshotPre === 'function') await snapshotPre(); db = seed(); db.settings.company = name; save(); }
          Object.assign(st, { company: id, companyName: name, owner: true, lastPull: null, paidUntil: null, seen: {}, mine: {}, force: {}, seenInit: 0 }); markAllDirty();
          I.resetSnap(); await sync(true);
          if (gate) ownerHere(); else rerender();
        } catch (err) { toast(err.message, 1); e.target.disabled = false; }
      };
      http('/rest/v1/companies?select=id,name,owner&order=created_at').then(list => {
        const box = $('#cList', el); if (!box) return;
        box.innerHTML = list.length
          ? `<p><b>شركاتك على السحابة</b> — فتح شركة سيستبدل البيانات الموجودة على هذا الجهاز ببيانات السحابة.</p>` + list.map(c => `<div class="acts" style="margin-bottom:6px"><button class="btn" data-cid="${c.id}">📂 فتح: ${esc(c.name)}</button></div>`).join('')
          : (gate ? '' : 'لا توجد شركات على السحابة بعد.');
        if (!list.length) { const nb = $('#cNewBox', el); if (nb) nb.hidden = false; }
        $$('[data-cid]', box).forEach(b => (b.onclick = async () => {
          const c = list.find(x => x.id === b.dataset.cid);
          if ((db.invoices.length || db.items.length) && !confirm(`سيتم استبدال بيانات هذا الجهاز ببيانات "${c.name}" من السحابة. متابعة؟`)) return;
          b.disabled = true;
          try { await openCompany(c); rerender(); toast('تم فتح الشركة وتنزيل البيانات ✓'); }
          catch (err) { toast(err.message, 1); b.disabled = false; }
        }));
      }).catch(err => { const box = $('#cList', el); if (box) box.innerHTML = `<span class="bad">${esc(err.message)}</span>`; });
      return;
    }

    wrap(`<p>الشركة: <b>${esc(st.companyName || '')}</b><br>الحساب: ${esc(st.session.email || '')}<br>آخر مزامنة: ${ago(st.lastSync)}${pending() ? ` — <b>${pending()}</b> تغيير بانتظار الرفع` : ''}</p>
      ${I.lastErr && I.lastErr !== 'offline' ? `<p class="bad">${esc(I.lastErr)}</p>` : ''}
      <div class="acts"><button class="btn pri" id="cSync">🔄 مزامنة الآن</button>${st.owner ? '<button class="btn" id="cAdd">👤 إضافة مستخدم</button>' : ''}<button class="btn red" id="cOut">تسجيل الخروج</button><button class="btn red" id="cWipe">🚪 خروج وحذف البيانات من هذا الجهاز</button></div>
      <p class="muted" style="margin-top:10px">التطبيق يعمل بدون إنترنت، وتُرفع التغييرات تلقائياً عند عودة الاتصال.</p>`);
    $('#cSync', el).onclick = async () => { await sync(true); rerender(); };
    // خروج عادي: ما بيصير إلا بعد ما يرتفع كل شي (وإلا بتضيع التعديلات يلي ما ارتفعت)
    $('#cOut', el).onclick = async e => {
      const b = e.target; b.disabled = true;
      const ok = await safeLogout();
      if (ok) { if (/^#\/(pos|sellersetup)/.test(location.hash)) route(); else rerender(); }
      else { b.disabled = false; rerender(); }
    };
    // خروج ومسح: بس بعد ما يتأكد إنه كل شي ارتفع عالسحابة (ما بيضيع شي)
    $('#cWipe', el).onclick = async e => {
      const b = e.target; b.disabled = true;
      try {
        if (!navigator.onLine) throw new Error('يتطلب اتصالاً بالإنترنت — يجب التأكد من رفع كل البيانات إلى السحابة قبل الحذف');
        await sync(true);
        if (pending()) throw new Error(`يوجد ${pending()} تغيير لم يُرفع بعد — اضغط «🔄 مزامنة الآن» ثم أعد المحاولة`);
        if (!confirm('سيُغلق البرنامج على هذا الجهاز وتُحذف منه كل البيانات (الفواتير والزبائن والمواد والنسخ التلقائية).\n\nتبقى بياناتك محفوظة في السحابة، وتعود عند تسجيل الدخول من جديد.\n\nمتابعة؟')) { b.disabled = false; return; }
        if (!logout()) throw new Error(`يوجد ${pending()} تغيير لم يُرفع بعد — اضغط «🔄 مزامنة الآن» ثم أعد المحاولة`);
        if (typeof wipeLocalData === 'function') await wipeLocalData(false);
        try { localStorage.removeItem(SKEY); } catch (er) { /* */ }
        toast('✓ حُذفت البيانات من هذا الجهاز');
        setTimeout(() => { location.hash = '#/'; location.reload(); }, 600);
      } catch (err) { toast(err.message, 1); b.disabled = false; }
    };
    if (st.owner) $('#cAdd', el).onclick = () => modal('إضافة مستخدم للشركة',
      `<p class="muted">يجب أن يكون المستخدم قد أنشأ حساباً من التطبيق أولاً (من جهازه: الإعدادات ← إنشاء حساب جديد). بعد إضافته يسجّل الدخول ويختار الشركة.</p>` + fields([{ k: 'email', l: 'إيميل المستخدم', t: 'email', req: 1, full: 1 }]), {
        saveText: 'إضافة',
        onSave: d => {
          http('/rest/v1/rpc/add_member', { method: 'POST', body: JSON.stringify({ p_company: st.company, p_email: d.email }) })
            .then(r => toast(r === 'ok' ? 'تمت إضافة المستخدم ✓' : 'لا يوجد حساب بهذا الإيميل — اطلب منه إنشاء حساب أولاً', r !== 'ok'))
            .catch(e => toast(e.message, 1));
        },
      });
  }
  // من شاشة نقطة البيع: المدير بيدخل بإيميله ← بيرجع الموبايل دفتر كامل (ما منلمس الجلسة إلا إذا الحساب صاحب شركة)
  async function ownerSwitch(email, password) {
    const j = await http('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }, false);
    const uid = j.user && j.user.id; if (!uid) throw new Error('تعذّر تسجيل الدخول');
    const { url, key } = cfg();
    const r = await fetch(url + '/rest/v1/companies?select=id,name,owner&owner=eq.' + uid + '&order=created_at', { headers: { apikey: key, Authorization: 'Bearer ' + j.access_token } });
    const list = r.ok ? await r.json() : [];
    if (!list.length) throw new Error('هذا الحساب ليس صاحب شركة — استخدم إيميل المدير الذي أنشأ الشركة');
    if (pending() && !confirm(`يوجد ${pending()} تغيير لم يُرفع بعد من نقطة البيع، وقد يضيع إذا تابعت. متابعة؟`)) return;
    setSession(j); st.posReq = null;
    const same = list.find(c => c.id === st.company);
    if (same) { st.owner = true; if (st.coll) { st.coll = null; st.collSig = ''; st.lastPull = null; } saveSt(); ownerHere(); setTimeout(() => sync(), 300); return; }
    await openCompany(list[0]);
  }
  return { card, ownerSwitch };
})());
