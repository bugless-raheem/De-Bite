import { useEffect, useMemo, useState } from "react";
import { BarChart3, ImagePlus, PackagePlus, RefreshCw, Search, Trash2, Upload } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type MenuItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  available: boolean;
  featured: boolean;
  options: unknown[];
};

type Analytics = {
  revenue: number;
  totalOrders: number;
  averageOrderValue: number;
  completedOrders: number;
  pendingOrders: number;
  unpaidOrders: number;
  paidOrders: number;
  processingOrders: number;
  cancelledOrders: number;
  trends: Array<{ date: string; revenue: number; orders: number }>;
  bestSelling: Array<{ name: string; quantity: number; revenue: number; image: string | null }>;
};

const naira = (value: number) => `₦${value.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: "Request failed" }));
    throw new Error(body.error ?? "Request failed");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function AdminMenuManagement() {
  const { toast } = useToast();
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [availability, setAvailability] = useState("all");
  const [editor, setEditor] = useState<MenuItem | null>(null);
  const [open, setOpen] = useState(false);
  const [deleteItem, setDeleteItem] = useState<MenuItem | null>(null);

  const load = async () => {
    setLoading(true);
    try { setItems(await api<MenuItem[]>("/api/menu")); }
    catch (error) { toast({ title: "Could not load menu", description: String(error), variant: "destructive" }); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const categories = useMemo(() => Array.from(new Set(items.map((item) => item.category))).sort(), [items]);
  const visible = items.filter((item) =>
    (!search || `${item.name} ${item.description}`.toLowerCase().includes(search.toLowerCase())) &&
    (category === "all" || item.category === category) &&
    (availability === "all" || (availability === "available" ? item.available : !item.available)),
  );

  const toggle = async (item: MenuItem) => {
    try {
      const updated = await api<MenuItem>(`/api/menu/${encodeURIComponent(item.id)}/availability`, { method: "PATCH", body: JSON.stringify({ available: !item.available }) });
      setItems((current) => current.map((value) => value.id === item.id ? updated : value));
      toast({ title: updated.available ? "Item available" : "Item unavailable" });
    } catch (error) { toast({ title: "Update failed", description: String(error), variant: "destructive" }); }
  };

  const remove = async () => {
    if (!deleteItem) return;
    try {
      await api(`/api/admin/menu/${encodeURIComponent(deleteItem.id)}`, { method: "DELETE" });
      setItems((current) => current.filter((item) => item.id !== deleteItem.id));
      setDeleteItem(null);
      toast({ title: "Menu item removed" });
    } catch (error) { toast({ title: "Could not remove item", description: String(error), variant: "destructive" }); }
  };

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="eyebrow !text-[hsl(var(--secondary))]">Menu library</p><h2 className="display mt-2 text-3xl">Manage every dish.</h2></div>
        <Button onClick={() => { setEditor(null); setOpen(true); }} className="btn-primary"><PackagePlus size={16} /> Add new food</Button>
      </div>
      <div className="grid gap-3 rounded-2xl border border-[hsl(var(--primary-foreground)/.12)] bg-[hsl(var(--primary-foreground)/.06)] p-4 sm:grid-cols-[1fr_180px_180px]">
        <label className="admin-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search food" /></label>
        <select value={category} onChange={(event) => setCategory(event.target.value)} className="admin-filter"><option value="all">All categories</option>{categories.map((value) => <option key={value}>{value}</option>)}</select>
        <select value={availability} onChange={(event) => setAvailability(event.target.value)} className="admin-filter"><option value="all">All availability</option><option value="available">Available</option><option value="unavailable">Unavailable</option></select>
      </div>
      {loading ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[1,2,3].map((item) => <div key={item} className="skeleton h-64 rounded-2xl opacity-20" />)}</div> :
        !visible.length ? <div className="admin-empty-state"><PackagePlus className="mx-auto mb-3 text-[hsl(var(--secondary))]" /><p className="display text-2xl">No menu items found.</p></div> :
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{visible.map((item) => (
          <article key={item.id} className="overflow-hidden rounded-2xl border border-[hsl(var(--primary-foreground)/.12)] bg-[hsl(var(--primary-foreground)/.06)]">
            <div className="h-44 overflow-hidden bg-black/10">{item.image ? <img src={item.image} alt={item.name} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><ImagePlus className="text-[hsl(var(--secondary))]" /></div>}</div>
            <div className="p-4">
              <div className="flex items-start justify-between gap-3"><div><p className="font-bold">{item.name}</p><p className="mt-1 text-xs text-[hsl(var(--primary-foreground)/.55)]">{item.category}</p></div><button type="button" onClick={() => void toggle(item)} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${item.available ? "bg-green-500/15 text-green-300" : "bg-white/10 text-white/50"}`}>{item.available ? "Available" : "Unavailable"}</button></div>
              <p className="mt-3 line-clamp-2 text-sm text-[hsl(var(--primary-foreground)/.62)]">{item.description}</p>
              <div className="mt-4 flex items-center justify-between"><span className="mono font-bold text-[hsl(var(--secondary))]">{naira(item.price)}</span><div className="flex gap-2"><button type="button" onClick={() => { setEditor(item); setOpen(true); }} className="rounded-full border border-[hsl(var(--primary-foreground)/.18)] px-3 py-2 text-xs font-bold">Edit</button><button type="button" aria-label={`Delete ${item.name}`} onClick={() => setDeleteItem(item)} className="rounded-full border border-red-400/30 px-3 py-2 text-red-300"><Trash2 size={14} /></button></div></div>
            </div>
          </article>
        ))}</div>}
      {open && <MenuEditor item={editor} onClose={() => setOpen(false)} onSaved={(saved) => { setItems((current) => editor ? current.map((item) => item.id === saved.id ? saved : item) : [saved, ...current]); setOpen(false); toast({ title: editor ? "Menu item updated" : "Menu item added" }); }} />}
      <Dialog open={Boolean(deleteItem)} onOpenChange={(value) => { if (!value) setDeleteItem(null); }}>
        <DialogContent><DialogHeader><DialogTitle>Remove {deleteItem?.name}?</DialogTitle><DialogDescription>This removes the active menu item. Existing order history remains available.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setDeleteItem(null)}>Cancel</Button><Button variant="destructive" onClick={() => void remove()}>Remove item</Button></DialogFooter></DialogContent>
      </Dialog>
    </section>
  );
}

function MenuEditor({ item, onClose, onSaved }: { item: MenuItem | null; onClose: () => void; onSaved: (item: MenuItem) => void }) {
  const { toast } = useToast();
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [price, setPrice] = useState(item ? String(item.price) : "");
  const [category, setCategory] = useState(item?.category ?? "");
  const [image, setImage] = useState(item?.image ?? "");
  const [available, setAvailable] = useState(item?.available ?? true);
  const [preview, setPreview] = useState(item?.image ?? "");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const pickFile = (file?: File) => {
    if (!file) return;
    if (!["image/jpeg","image/png","image/webp","image/gif"].includes(file.type)) { toast({ title: "Unsupported image", description: "Use JPEG, PNG, WebP or GIF.", variant: "destructive" }); return; }
    if (file.size > 5 * 1024 * 1024) { toast({ title: "Image too large", description: "Maximum size is 5 MB.", variant: "destructive" }); return; }
    setPreview(URL.createObjectURL(file));
    setUploading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result ?? "");
        const separator = dataUrl.indexOf(",");
        if (separator < 0) throw new Error("Could not read the selected image");
        const dataBase64 = dataUrl.slice(separator + 1);
        const uploaded = await api<{ imageUrl: string }>("/api/admin/menu/images/upload", { method: "POST", body: JSON.stringify({ fileName: file.name, contentType: file.type, dataBase64 }) });
        setImage(uploaded.imageUrl);
        setPreview(uploaded.imageUrl);
      } catch (error) { toast({ title: "Image upload unavailable", description: String(error), variant: "destructive" }); }
      finally { setUploading(false); }
    };
    reader.onerror = () => {
      setUploading(false);
      toast({ title: "Image upload unavailable", description: "Could not read the selected image.", variant: "destructive" });
    };
    reader.readAsDataURL(file);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const body = { name, description, price: Number(price), category, image, available, featured: item?.featured ?? false, options: item?.options ?? [] };
      const saved = await api<MenuItem>(item ? `/api/admin/menu/${encodeURIComponent(item.id)}` : "/api/admin/menu", { method: item ? "PATCH" : "POST", body: JSON.stringify(body) });
      onSaved(saved);
    } catch (error) { toast({ title: "Could not save menu item", description: String(error), variant: "destructive" }); }
    finally { setSaving(false); }
  };

  return <Dialog open onOpenChange={(value) => { if (!value) onClose(); }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>{item ? "Edit food" : "Add new food"}</DialogTitle><DialogDescription>Changes appear on the customer menu after saving.</DialogDescription></DialogHeader><form onSubmit={save} className="grid gap-4 sm:grid-cols-2"><label className="sm:col-span-2">Food name<input required value={name} onChange={(event) => setName(event.target.value)} className="input-field mt-2 w-full" /></label><label>Description<textarea required value={description} onChange={(event) => setDescription(event.target.value)} className="input-field mt-2 min-h-24 w-full" /></label><div className="space-y-4"><label className="block">Price (₦)<input required type="number" min="1" step="1" value={price} onChange={(event) => setPrice(event.target.value)} className="input-field mt-2 w-full" /></label><label className="block">Category<input required value={category} onChange={(event) => setCategory(event.target.value)} className="input-field mt-2 w-full" /></label></div><label className="block sm:col-span-2">Food image<div className="mt-2 flex items-center gap-4"><div className="h-28 w-28 overflow-hidden rounded-xl bg-black/10">{preview ? <img src={preview} alt="Preview" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><Upload /></div>}</div><div><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(event) => pickFile(event.target.files?.[0])} /><p className="mt-2 text-xs text-[hsl(var(--muted-foreground))]">{uploading ? "Uploading image…" : "JPEG, PNG, WebP or GIF · max 5 MB"}</p></div></div></label><label className="sm:col-span-2">Or public image URL<input type="url" value={image} onChange={(event) => { setImage(event.target.value); setPreview(event.target.value); }} className="input-field mt-2 w-full" /></label><label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" checked={available} onChange={(event) => setAvailable(event.target.checked)} /> Available to order</label><DialogFooter className="sm:col-span-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || uploading}>{saving ? "Saving…" : "Save food"}</Button></DialogFooter></form></DialogContent></Dialog>;
}

export function RevenueAnalytics() {
  const { toast } = useToast();
  const [period, setPeriod] = useState("30d");
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const load = async () => {
    setLoading(true);
    try { setData(await api<Analytics>(`/api/admin/analytics?period=${encodeURIComponent(period)}`)); }
    catch (error) { toast({ title: "Could not load analytics", description: String(error), variant: "destructive" }); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, [period]);

  const cards = data ? [
    ["Total revenue", naira(data.revenue)],
    ["Total orders", data.totalOrders.toLocaleString("en-NG")],
    ["Average order", naira(data.averageOrderValue)],
    ["Completed", data.completedOrders.toLocaleString("en-NG")],
    ["Paid", data.paidOrders.toLocaleString("en-NG")],
    ["Unpaid", data.unpaidOrders.toLocaleString("en-NG")],
    ["Pending", data.pendingOrders.toLocaleString("en-NG")],
    ["Cancelled", data.cancelledOrders.toLocaleString("en-NG")],
  ] : [];

  return <section className="space-y-5"><div className="flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow !text-[hsl(var(--secondary))]">Business intelligence</p><h2 className="display mt-2 text-3xl">Revenue overview.</h2></div><div className="flex items-center gap-2"><select value={period} onChange={(event) => setPeriod(event.target.value)} className="admin-filter"><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option><option value="month">This month</option><option value="all">All time</option></select><button type="button" onClick={() => void load()} className="admin-refresh-button"><RefreshCw size={15} /></button></div></div>
    {loading ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[1,2,3,4,5,6].map((item) => <div key={item} className="skeleton h-28 rounded-2xl opacity-20" />)}</div> : data && <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{cards.map(([label, value]) => <article key={label} className="rounded-2xl border border-[hsl(var(--primary-foreground)/.12)] bg-[hsl(var(--primary-foreground)/.06)] p-5"><div className="flex items-center gap-3"><span className="admin-metric-icon"><BarChart3 size={18} /></span><p className="text-xs uppercase tracking-wider text-[hsl(var(--primary-foreground)/.55)]">{label}</p></div><p className="mono mt-4 text-3xl font-bold">{value}</p></article>)}</div>
      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]"><article className="rounded-2xl border border-[hsl(var(--primary-foreground)/.12)] bg-[hsl(var(--primary-foreground)/.06)] p-5"><p className="font-bold">Paid sales trend</p><div className="mt-5 h-72">{data.trends.length ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={data.trends}><CartesianGrid stroke="rgba(255,255,255,.08)" vertical={false} /><XAxis dataKey="date" tick={{ fill: "rgba(255,255,255,.55)", fontSize: 11 }} /><YAxis tick={{ fill: "rgba(255,255,255,.55)", fontSize: 11 }} tickFormatter={(value) => `₦${Number(value).toLocaleString("en-NG")}`} /><Tooltip formatter={(value) => naira(Number(value))} /><Area type="monotone" dataKey="revenue" stroke="#f4a261" fill="#f4a261" fillOpacity={0.18} /></AreaChart></ResponsiveContainer> : <div className="flex h-full items-center justify-center text-sm text-[hsl(var(--primary-foreground)/.55)]">No paid sales in this period.</div>}</div></article>
      <article className="rounded-2xl border border-[hsl(var(--primary-foreground)/.12)] bg-[hsl(var(--primary-foreground)/.06)] p-5"><p className="font-bold">Best-selling food</p><div className="mt-4 space-y-3">{data.bestSelling.length ? data.bestSelling.map((item) => <div key={item.name} className="flex items-center gap-3 border-b border-[hsl(var(--primary-foreground)/.08)] pb-3 last:border-0"><div className="h-12 w-12 overflow-hidden rounded-xl bg-black/10">{item.image ? <img src={item.image} alt="" className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center"><ImagePlus size={16} /></div>}</div><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.name}</p><p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">{item.quantity} sold · {naira(item.revenue)}</p></div></div>) : <p className="text-sm text-[hsl(var(--primary-foreground)/.55)]">No sales records for this period.</p>}</div></article></div>
      <article className="grid grid-cols-2 gap-3 rounded-2xl border border-[hsl(var(--primary-foreground)/.12)] bg-[hsl(var(--primary-foreground)/.06)] p-5 sm:grid-cols-4"><div><p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">Completed</p><p className="mono mt-2 text-2xl">{data.completedOrders}</p></div><div><p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">Processing</p><p className="mono mt-2 text-2xl">{data.processingOrders}</p></div><div><p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">Pending</p><p className="mono mt-2 text-2xl">{data.pendingOrders}</p></div><div><p className="text-xs text-[hsl(var(--primary-foreground)/.55)]">Cancelled</p><p className="mono mt-2 text-2xl">{data.cancelledOrders}</p></div></article>
    </>}
  </section>;
}
