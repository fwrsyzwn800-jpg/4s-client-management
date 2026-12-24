import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

const statuses = {
  blocked: { label: "غير مرغوب", color: "red", risk: 4 },
  suspicious: { label: "يحتاج مراجعة", color: "amber", risk: 3 },
  below: { label: "عميل جديد", color: "blue", risk: 2 },
  trusted: { label: "موثوق", color: "green", risk: 1 },
} as const;

const behaviors = {
  cancel_after_dispatch: "إلغاء بعد تحرك الأخصائي",
  gender_request: "طلب غير مناسب",
  time_waster: "تأخير أو مماطلة",
  ask_cancel: "استفسار ثم إلغاء",
  normal: "التزام جيد",
} as const;

type Status = keyof typeof statuses;
type Behavior = keyof typeof behaviors;
type Client = {
  id: string;
  name: string;
  phone: string;
  hotel: string;
  coords: string;
  status: Status;
  behavior: Behavior;
  visits: number;
  cancels: number;
  notes: string;
  created_at: string;
  updated_at: string;
};
type ClientForm = Omit<Client, "id" | "created_at" | "updated_at">;

const emptyForm: ClientForm = {
  name: "",
  phone: "",
  hotel: "",
  coords: "",
  status: "below",
  behavior: "ask_cancel",
  visits: 0,
  cancels: 0,
  notes: "",
};

function normalizePhone(phone: string) {
  return phone.replace(/\D/g, "").replace(/^00966/, "966").replace(/^966/, "0");
}

function whatsappNumber(phone: string) {
  let number = phone.replace(/\D/g, "");
  if (number.startsWith("00")) number = number.slice(2);
  if (number.startsWith("0")) number = `966${number.slice(1)}`;
  if (number.startsWith("5") && number.length === 9) number = `966${number}`;
  return number;
}

function coords(value: string) {
  const match = value.match(/(-?\d{1,2}\.\d+)\s*[,/@]\s*(-?\d{1,3}\.\d+)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) {
  const radians = (value: number) => (value * Math.PI) / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const value =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.lat)) *
      Math.cos(radians(b.lat)) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(12_742_000 * Math.asin(Math.sqrt(value)));
}

function mapsUrl(client: Client) {
  const point = coords(client.coords);
  return point
    ? `https://www.google.com/maps?q=${point.lat},${point.lng}`
    : `https://www.google.com/maps/search/${encodeURIComponent(client.hotel || client.coords)}`;
}

function whatsappUrl(client: Pick<Client, "phone" | "name">) {
  const number = whatsappNumber(client.phone);
  const message = encodeURIComponent(
    `السلام عليكم ${client.name}، معك مركز فورسيزون 4S للمساج`,
  );
  return number ? `https://wa.me/${number}?text=${message}` : null;
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [forgotPassword, setForgotPassword] = useState(false);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [behaviorFilter, setBehaviorFilter] = useState("all");
  const [sort, setSort] = useState("new");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ClientForm>(emptyForm);
  const [riskOpen, setRiskOpen] = useState(false);
  const [riskPhone, setRiskPhone] = useState("");
  const [riskCoords, setRiskCoords] = useState("");
  const [riskResult, setRiskResult] = useState("");

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setError(sessionError.message);
      setSession(data.session);
      setAuthReady(true);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setError("");
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || !supabase) {
      setClients([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    supabase
      .from("clients")
      .select("*")
      .order("updated_at", { ascending: false })
      .then(({ data, error: loadError }) => {
        if (!active) return;
        if (loadError) setError(loadError.message);
        else setClients((data ?? []) as Client[]);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session]);

  const filteredClients = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    const result = clients.filter((client) => {
      const matchesQuery =
        !term ||
        [
          client.name,
          client.phone,
          normalizePhone(client.phone),
          client.hotel,
          client.coords,
          client.notes,
        ]
          .join(" ")
          .toLocaleLowerCase()
          .includes(term);
      return (
        matchesQuery &&
        (statusFilter === "all" || client.status === statusFilter) &&
        (behaviorFilter === "all" || client.behavior === behaviorFilter)
      );
    });
    if (sort === "name") result.sort((a, b) => a.name.localeCompare(b.name, "ar"));
    if (sort === "risk")
      result.sort(
        (a, b) => statuses[b.status].risk - statuses[a.status].risk,
      );
    return result;
  }, [clients, query, statusFilter, behaviorFilter, sort]);

  const stats = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(statuses).map((status) => [
          status,
          clients.filter((client) => client.status === status).length,
        ]),
      ) as Record<Status, number>,
    [clients],
  );

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setError("");
    if (forgotPassword) {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email);
      if (resetError) setError(resetError.message);
      else setNotice("تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك.");
      return;
    }
    const { error: loginError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (loginError) setError("تعذر تسجيل الدخول. تحقق من البريد وكلمة المرور.");
  }

  async function signOut() {
    if (!supabase) return;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) setError(signOutError.message);
  }

  function startCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setError("");
    setEditorOpen(true);
  }

  function startEdit(client: Client) {
    setEditingId(client.id);
    setForm({
      name: client.name,
      phone: client.phone,
      hotel: client.hotel || "",
      coords: client.coords || "",
      status: client.status,
      behavior: client.behavior,
      visits: client.visits,
      cancels: client.cancels,
      notes: client.notes || "",
    });
    setError("");
    setEditorOpen(true);
  }

  async function saveClient(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !session) return;
    const cleanPhone = form.phone.trim();
    if (!cleanPhone) {
      setError("أدخل رقم الجوال.");
      return;
    }
    const duplicate = clients.find(
      (client) =>
        client.id !== editingId &&
        normalizePhone(client.phone) === normalizePhone(cleanPhone),
    );
    if (duplicate) {
      setError(`هذا الرقم مسجل بالفعل باسم ${duplicate.name}.`);
      return;
    }
    setError("");
    const record = {
      ...form,
      name: form.name.trim() || "عميل بدون اسم",
      phone: cleanPhone,
      hotel: form.hotel.trim(),
      coords: form.coords.trim(),
      notes: form.notes.trim(),
      visits: Math.max(0, Number(form.visits) || 0),
      cancels: Math.max(0, Number(form.cancels) || 0),
    };
    const result = editingId
      ? await supabase.from("clients").update(record).eq("id", editingId).select().single()
      : await supabase
          .from("clients")
          .insert({ ...record, owner_id: session.user.id })
          .select()
          .single();
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setClients((current) =>
      editingId
        ? current.map((client) => (client.id === editingId ? (result.data as Client) : client))
        : [result.data as Client, ...current],
    );
    setEditorOpen(false);
    setNotice(editingId ? "تم تحديث بيانات العميل." : "تمت إضافة العميل.");
  }

  async function deleteClient(client: Client) {
    if (!supabase || !window.confirm(`تأكيد حذف سجل ${client.name}؟`)) return;
    const { error: deleteError } = await supabase
      .from("clients")
      .delete()
      .eq("id", client.id);
    if (deleteError) setError(deleteError.message);
    else {
      setClients((current) => current.filter((item) => item.id !== client.id));
      setNotice("تم حذف السجل.");
    }
  }

  async function importBackup(file?: File) {
    if (!file || !supabase || !session) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!Array.isArray(parsed)) throw new Error("يجب أن يحتوي الملف على قائمة سجلات.");
      const rows = parsed.map((item: Record<string, unknown>) => {
        if (typeof item.phone !== "string" || !item.phone.trim())
          throw new Error("يوجد سجل بلا رقم جوال صالح.");
        const status = typeof item.status === "string" && Object.hasOwn(statuses, item.status)
          ? item.status as Status
          : "below";
        const behavior = typeof item.behavior === "string" && Object.hasOwn(behaviors, item.behavior)
          ? item.behavior as Behavior
          : "ask_cancel";
        return {
          owner_id: session.user.id,
          name: typeof item.name === "string" ? item.name : "عميل بدون اسم",
          phone: item.phone.trim(),
          hotel: typeof item.hotel === "string" ? item.hotel : "",
          coords: typeof item.coords === "string" ? item.coords : "",
          notes: typeof item.notes === "string" ? item.notes : "",
          status,
          behavior,
          visits: Math.max(0, Number(item.visits) || 0),
          cancels: Math.max(0, Number(item.cancels) || 0),
        };
      });
      if (!rows.length) throw new Error("ملف النسخة الاحتياطية فارغ.");
      const { data, error: importError } = await supabase
        .from("clients")
        .insert(rows)
        .select();
      if (importError) throw importError;
      setClients((current) => [...(data as Client[]), ...current]);
      setNotice(`تم استيراد ${rows.length} سجل.`);
    } catch (importError) {
      setError(
        importError instanceof Error ? importError.message : "تعذر استيراد الملف.",
      );
    }
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(clients, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `4s-clients-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function runRiskCheck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizePhone(riskPhone);
    const point = coords(riskCoords);
    const matches = clients.flatMap((client) => {
      const findings: string[] = [];
      if (normalized && normalized === normalizePhone(client.phone))
        findings.push(`تطابق رقم الهاتف مع ${client.name}`);
      const clientPoint = coords(client.coords);
      if (point && clientPoint) {
        const distance = distanceMeters(point, clientPoint);
        if (distance <= 250) findings.push(`موقع قريب (${distance} م) من ${client.name}`);
      }
      return findings.map((finding) => ({ finding, status: client.status }));
    });
    const risk = matches.some((item) => item.status === "blocked")
      ? "مرتفع — راجع سجل العميل قبل تأكيد الحجز."
      : matches.some((item) => item.status === "suspicious")
        ? "يحتاج مراجعة — تحقق من التفاصيل قبل تأكيد الحجز."
        : matches.length
          ? "توجد مطابقة — راجعها قبل اتخاذ القرار."
          : "لا توجد مطابقات في سجلاتك.";
    setRiskResult(`${risk}${matches.length ? `\n${matches.map((item) => `• ${item.finding}`).join("\n")}` : ""}`);
  }

  function downloadCsv() {
    const columns = ["name", "phone", "hotel", "coords", "status", "behavior", "visits", "cancels", "notes"];
    const rows = filteredClients.map((client) =>
      columns
        .map((column) => {
          let value = String(client[column as keyof Client] ?? "");
          if (/^\s*[=+\-@]/.test(value)) value = `'${value}`;
          return `"${value.replaceAll('"', '""')}"`;
        })
        .join(","),
    );
    const content = `\uFEFF${columns.join(",")}\n${rows.join("\n")}`;
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "4s-filtered-clients.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="setup-screen">
        <section className="setup-card">
          <div className="brand-mark">4S</div>
          <p className="eyebrow">إعداد أول مرة</p>
          <h1>اربط قاعدة البيانات لتشغيل النظام</h1>
          <p>
            أنشئ مشروع Supabase، نفّذ <code>supabase/schema.sql</code>، ثم أضف
            عنوان المشروع والمفتاح العام إلى ملف <code>.env</code>.
          </p>
          <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">
            فتح لوحة Supabase ↗
          </a>
        </section>
      </main>
    );
  }

  if (!authReady) return <div className="loading-screen">جارٍ التحقق من الجلسة...</div>;

  if (!session) {
    return (
      <main className="login-screen">
        <section className="login-card">
          <div className="brand-mark">4S</div>
          <p className="eyebrow">مركز فورسيزون</p>
          <h1>{forgotPassword ? "استعادة كلمة المرور" : "مرحبًا بعودتك"}</h1>
          <p className="muted">نظام إدارة العملاء والحجوزات</p>
          <form onSubmit={handleLogin} className="stack">
            <label>
              البريد الإلكتروني
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                dir="ltr"
              />
            </label>
            {!forgotPassword && (
              <label>
                كلمة المرور
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  dir="ltr"
                />
              </label>
            )}
            {error && <p className="form-error">{error}</p>}
            {notice && <p className="form-success">{notice}</p>}
            <button className="button primary" type="submit">
              {forgotPassword ? "إرسال رابط الاستعادة" : "تسجيل الدخول"}
            </button>
          </form>
          <button
            className="text-button"
            onClick={() => {
              setForgotPassword((value) => !value);
              setError("");
              setNotice("");
            }}
          >
            {forgotPassword ? "العودة لتسجيل الدخول" : "نسيت كلمة المرور؟"}
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark small">4S</div>
          <div>
            <p className="eyebrow">مركز فورسيزون</p>
            <h1>إدارة العملاء</h1>
          </div>
        </div>
        <div className="top-actions">
          <span className="user-email" dir="ltr">{session.user.email}</span>
          <button className="button subtle" onClick={signOut}>خروج</button>
        </div>
      </header>

      <section className="welcome-row">
        <div>
          <h2>نظرة عامة</h2>
          <p className="muted">إدارة منظمة وسريعة لسجلات العملاء.</p>
        </div>
        <div className="toolbar">
          <button className="button subtle" onClick={() => { setRiskOpen(true); setRiskResult(""); }}>
            ◉ فحص استفسار
          </button>
          <label className="button subtle file-button">
            استيراد نسخة
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                void importBackup(event.target.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          </label>
          <button className="button subtle" onClick={exportBackup}>تصدير JSON</button>
          <button className="button subtle" onClick={downloadCsv}>تصدير CSV</button>
          <button className="button primary" onClick={startCreate}>＋ عميل جديد</button>
        </div>
      </section>

      {(error || notice) && (
        <div className={`feedback ${error ? "feedback-error" : "feedback-success"}`} role="status">
          <span>{error || notice}</span>
          <button aria-label="إغلاق" onClick={() => { setError(""); setNotice(""); }}>×</button>
        </div>
      )}

      <section className="stats-grid" aria-label="إحصائيات العملاء">
        <article className="stat-card"><span className="stat-icon">◎</span><strong>{clients.length}</strong><span>كل العملاء</span></article>
        <article className="stat-card"><span className="stat-icon green">✓</span><strong>{stats.trusted}</strong><span>موثوق</span></article>
        <article className="stat-card"><span className="stat-icon amber">!</span><strong>{stats.suspicious}</strong><span>يحتاج مراجعة</span></article>
        <article className="stat-card"><span className="stat-icon red">×</span><strong>{stats.blocked}</strong><span>غير مرغوب</span></article>
      </section>

      <section className="directory">
        <div className="directory-heading">
          <div>
            <h2>دليل العملاء</h2>
            <p className="muted">{filteredClients.length} سجل مطابق</p>
          </div>
          <div className="filters">
            <label className="search-field">
              <span>⌕</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="ابحث بالاسم أو الرقم أو الموقع..."
              />
            </label>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="تصفية حسب التصنيف">
              <option value="all">كل التصنيفات</option>
              {Object.entries(statuses).map(([value, status]) => <option key={value} value={value}>{status.label}</option>)}
            </select>
            <select value={behaviorFilter} onChange={(event) => setBehaviorFilter(event.target.value)} aria-label="تصفية حسب السلوك">
              <option value="all">كل الملاحظات</option>
              {Object.entries(behaviors).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="ترتيب النتائج">
              <option value="new">الأحدث</option>
              <option value="name">الاسم</option>
              <option value="risk">الأعلى مخاطرة</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="empty-state">جارٍ تحميل السجلات...</div>
        ) : filteredClients.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">⌕</span>
            <h3>{clients.length ? "لا توجد نتائج مطابقة" : "ابدأ بإضافة أول عميل"}</h3>
            <p className="muted">{clients.length ? "غيّر كلمات البحث أو الفلاتر." : "ستظهر سجلاتك هنا بعد إضافتها."}</p>
            {!clients.length && <button className="button primary" onClick={startCreate}>＋ إضافة عميل</button>}
          </div>
        ) : (
          <div className="client-grid">
            {filteredClients.map((client) => {
              const status = statuses[client.status] ?? statuses.below;
              const wa = whatsappUrl(client);
              return (
                <article className="client-card" key={client.id}>
                  <div className="client-card-head">
                    <div className="avatar">{(client.name.trim()[0] || "ع").toLocaleUpperCase("ar")}</div>
                    <div className="client-title">
                      <h3>{client.name}</h3>
                      <span className={`badge ${status.color}`}>{status.label}</span>
                    </div>
                    <button className="icon-button" aria-label={`تعديل ${client.name}`} onClick={() => startEdit(client)}>•••</button>
                  </div>
                  <div className="client-info">
                    <p><span>الهاتف</span><b dir="ltr">{client.phone}</b></p>
                    <p><span>الموقع</span><b>{client.hotel || "غير محدد"}</b></p>
                    <p><span>السلوك</span><b>{behaviors[client.behavior] || "غير محدد"}</b></p>
                  </div>
                  <div className="visit-row">
                    <span>الجلسات <b>{client.visits}</b></span>
                    <span>الإلغاءات <b>{client.cancels}</b></span>
                  </div>
                  {client.notes && <p className="client-notes">{client.notes}</p>}
                  <div className="client-actions">
                    {wa && <a className="button whatsapp" href={wa} target="_blank" rel="noreferrer">واتساب ↗</a>}
                    <a className="button subtle" href={mapsUrl(client)} target="_blank" rel="noreferrer">الخريطة ↗</a>
                    <button className="button subtle" onClick={() => startEdit(client)}>تعديل</button>
                    <button className="button danger-quiet" onClick={() => void deleteClient(client)}>حذف</button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {editorOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditorOpen(false); }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="editor-title">
            <div className="modal-heading">
              <div><p className="eyebrow">سجل العميل</p><h2 id="editor-title">{editingId ? "تعديل البيانات" : "إضافة عميل"}</h2></div>
              <button className="icon-button close-button" aria-label="إغلاق" onClick={() => setEditorOpen(false)}>×</button>
            </div>
            <form onSubmit={saveClient} className="form-grid">
              <label>اسم العميل<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
              <label>رقم الجوال *<input required type="tel" inputMode="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="05xxxxxxxx" dir="ltr" /></label>
              <label>الفندق أو الحي<input value={form.hotel} onChange={(event) => setForm({ ...form, hotel: event.target.value })} /></label>
              <label>إحداثيات أو رابط خرائط<input value={form.coords} onChange={(event) => setForm({ ...form, coords: event.target.value })} placeholder="21.5812, 39.1621" dir="ltr" /></label>
              <label>التصنيف<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as Status })}>{Object.entries(statuses).map(([value, status]) => <option key={value} value={value}>{status.label}</option>)}</select></label>
              <label>ملاحظة سلوكية<select value={form.behavior} onChange={(event) => setForm({ ...form, behavior: event.target.value as Behavior })}>{Object.entries(behaviors).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label>الجلسات المكتملة<input type="number" min="0" value={form.visits} onChange={(event) => setForm({ ...form, visits: Number(event.target.value) })} /></label>
              <label>الإلغاءات<input type="number" min="0" value={form.cancels} onChange={(event) => setForm({ ...form, cancels: Number(event.target.value) })} /></label>
              <label className="full-width">ملاحظات<textarea rows={3} value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></label>
              {error && <p className="form-error full-width">{error}</p>}
              <div className="modal-actions full-width">
                <button className="button subtle" type="button" onClick={() => setEditorOpen(false)}>إلغاء</button>
                <button className="button primary" type="submit">{editingId ? "حفظ التعديلات" : "حفظ العميل"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {riskOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setRiskOpen(false); }}>
          <section className="modal-card narrow" role="dialog" aria-modal="true" aria-labelledby="risk-title">
            <div className="modal-heading">
              <div><p className="eyebrow">مراجعة داخلية</p><h2 id="risk-title">فحص استفسار جديد</h2></div>
              <button className="icon-button close-button" aria-label="إغلاق" onClick={() => setRiskOpen(false)}>×</button>
            </div>
            <form className="stack" onSubmit={runRiskCheck}>
              <label>رقم الجوال<input type="tel" value={riskPhone} onChange={(event) => setRiskPhone(event.target.value)} placeholder="05xxxxxxxx" dir="ltr" /></label>
              <label>الإحداثيات (اختياري)<input value={riskCoords} onChange={(event) => setRiskCoords(event.target.value)} placeholder="21.5812, 39.1621" dir="ltr" /></label>
              <p className="helper-text">الفحص يقارن المعلومات بسجلات منشأتك فقط، ولا يثبت هوية الشخص أو سلوكه.</p>
              <button className="button primary" type="submit">فحص السجلات</button>
            </form>
            {riskResult && <pre className="risk-result">{riskResult}</pre>}
          </section>
        </div>
      )}
    </main>
  );
}

export default App;
