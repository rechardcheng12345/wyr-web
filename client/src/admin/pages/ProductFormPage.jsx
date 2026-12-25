import { ArrowDown, ArrowLeft, ArrowUp, ExternalLink, ImageOff, Loader2, Plus, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FormField, Select } from "../components/FormField";
import { PageHeader } from "../components/PageHeader";
import { getProduct, listCategories, saveProduct, uploadFile } from "../services/productsService";

const newKey = () => crypto.randomUUID();
const emptyVariant = () => ({ key: newKey(), id: null, sku: "", name: "", price: "", specialPrice: "", weightG: "", lengthCm: "", widthCm: "", heightCm: "", stock: "0", reserved: 0, hasPriceTiers: false });
const DIMENSIONS = [
  ["lengthCm", "length"],
  ["widthCm", "width"],
  ["heightCm", "height"],
];

// Product information master (server/src/product-info.js). rows = textarea height; otherwise a one-line input.
const INFO_FIELDS = [
  { key: "brand", label: "Brand", placeholder: "e.g. NXP, Impinj" },
  { key: "model", label: "Model / part number" },
  { key: "origin", label: "Country of origin", placeholder: "e.g. China" },
  { key: "warranty", label: "Warranty", placeholder: "e.g. 1 year" },
  { key: "specs", label: "Specifications", rows: 6, placeholder: "One per line, e.g.\nChip: NTAG215\nMemory: 504 bytes\nSize: 25 mm diameter" },
  { key: "inTheBox", label: "In the box", rows: 3, placeholder: "What the buyer receives, one per line" },
  { key: "compatibility", label: "Compatibility", rows: 3, placeholder: "Phones, readers or systems it works with" },
  { key: "keywords", label: "Search keywords", rows: 2, placeholder: "Words buyers search for, comma separated" },
  { key: "aiNotes", label: "Notes for AI", rows: 4, placeholder: "Selling points, who it's for, claims to avoid. Used when AI writes listings." },
];
const textareaClass =
  "border-input focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm";

const EMPTY = {
  name: "",
  displayName: "",
  soldBase: "0",
  autoDisplayName: "",
  slug: "",
  categoryId: "",
  parentSku: "",
  description: "",
  isActive: true,
  showOnGoogle: true,
  productType: "physical",
  ...Object.fromEntries(INFO_FIELDS.map((f) => [f.key, ""])),
  images: [],
  faqs: [],
  videos: [],
  variants: [emptyVariant()],
  marketplaces: { shopee: "", lazada: "" },
};

function slugify(text) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const blank = (v) => (v == null ? "" : String(v));

function fromServer(p) {
  return {
    ...p,
    categoryId: blank(p.categoryId),
    soldBase: blank(p.soldBase ?? 0),
    images: p.images.map((url) => ({ key: newKey(), url })),
    faqs: p.faqs.map((f) => ({ ...f, key: newKey() })),
    videos: p.videos.map((v) => ({ ...v, key: newKey() })),
    variants: p.variants.map((v) => ({
      ...v,
      key: newKey(),
      price: blank(v.price),
      specialPrice: blank(v.specialPrice),
      weightG: blank(v.weightG),
      lengthCm: blank(v.lengthCm),
      widthCm: blank(v.widthCm),
      heightCm: blank(v.heightCm),
      stock: blank(v.stock),
    })),
  };
}

function toServer(form) {
  return {
    id: form.id,
    name: form.name,
    displayName: form.displayName,
    soldBase: form.soldBase === "" ? 0 : Number(form.soldBase),
    slug: form.slug,
    categoryId: form.categoryId === "" ? null : Number(form.categoryId),
    parentSku: form.parentSku,
    description: form.description,
    isActive: form.isActive,
    showOnGoogle: form.showOnGoogle,
    productType: form.productType,
    ...Object.fromEntries(INFO_FIELDS.map((f) => [f.key, form[f.key]])),
    images: form.images.map((i) => i.url.trim()).filter(Boolean),
    faqs: form.faqs.map(({ question, answer, questionMs, answerMs }) => ({ question, answer, questionMs, answerMs })),
    videos: form.videos.map(({ url, title }) => ({ url, title })),
    variants: form.variants.map(({ id, sku, name, price, specialPrice, weightG, lengthCm, widthCm, heightCm, stock }) => ({
      id,
      sku,
      name,
      price,
      specialPrice,
      weightG,
      lengthCm,
      widthCm,
      heightCm,
      stock: stock === "" ? 0 : Number(stock),
    })),
    marketplaces: form.marketplaces,
  };
}

function move(list, index, delta) {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item);
  return next;
}

export function ProductFormPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const [form, setForm] = useState(isNew ? EMPTY : null);
  const [categories, setCategories] = useState([]);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [newImage, setNewImage] = useState("");

  useEffect(() => {
    listCategories().then(setCategories).catch(() => setCategories([]));
    if (!isNew) {
      getProduct(id)
        .then((p) => setForm(fromServer(p)))
        .catch((err) => setLoadError(err.status === 404 ? "This product no longer exists." : err.message));
    }
  }, [id, isNew]);

  if (loadError) {
    return (
      <div className="py-16 text-center">
        <p className="text-destructive">{loadError}</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/system/products">Back to products</Link>
        </Button>
      </div>
    );
  }
  if (!form) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="text-muted-foreground size-6 animate-spin" />
      </div>
    );
  }

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setVariant = (key, patch) => set({ variants: form.variants.map((v) => (v.key === key ? { ...v, ...patch } : v)) });

  function onNameChange(name) {
    set(slugTouched ? { name } : { name, slug: slugify(name) });
  }

  function addImage() {
    const url = newImage.trim();
    if (!url) return;
    set({ images: [...form.images, { key: newKey(), url }] });
    setNewImage("");
  }

  async function onSubmit(e) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setFormError("");
    try {
      const saved = await saveProduct(toServer(form));
      window.dispatchEvent(new Event("admin:products-changed"));
      navigate("/system/products", { state: { notice: `${isNew ? "Added" : "Saved"} "${saved.name}".` } });
    } catch (err) {
      setErrors(err.body?.fields ?? {});
      setFormError(err.message);
      setSaving(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const imageError = Object.keys(errors).find((k) => k.startsWith("images"));

  return (
    <form onSubmit={onSubmit} noValidate>
      <Link to="/system/products" className="text-muted-foreground hover:text-foreground mb-3 inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="size-4" />
        Products
      </Link>
      <PageHeader
        title={isNew ? "Add product" : "Edit product"}
        description={isNew ? "New products appear on the public shop as soon as you save, if “Show on shop” is on." : form.name}
        actions={
          <>
            {!isNew && form.isActive && (
              <Button variant="outline" asChild>
                <a href={`/products/${form.slug}`} target="_blank" rel="noreferrer">
                  <ExternalLink />
                  View on site
                </a>
              </Button>
            )}
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              {isNew ? "Add product" : "Save changes"}
            </Button>
          </>
        }
      />

      {formError && (
        <p role="alert" className="text-destructive mb-4 rounded-md bg-red-50 px-3 py-2 text-sm">
          {formError}
        </p>
      )}
      {form.needsSetup && <SetupNotice form={form} />}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <Card>
            <CardContent className="grid gap-4 p-5 sm:grid-cols-2">
              <h2 className="font-semibold sm:col-span-2">Details</h2>
              <FormField label="Product name" htmlFor="name" error={errors.name} className="sm:col-span-2">
                <Input id="name" value={form.name} onChange={(e) => onNameChange(e.target.value)} />
              </FormField>
              <FormField label="Display name (optional)" htmlFor="displayName" error={errors.displayName} className="sm:col-span-2">
                <Input
                  id="displayName"
                  value={form.displayName}
                  maxLength={255}
                  placeholder={form.autoDisplayName || "Short name for cards, headings and the cart"}
                  onChange={(e) => set({ displayName: e.target.value })}
                />
                <p className="text-muted-foreground text-xs">
                  Shown on product cards, the product heading and the cart. Empty = the product name, cleaned up automatically
                  {form.autoDisplayName ? ` ("${form.autoDisplayName}")` : ""}.
                </p>
              </FormField>
              <FormField label="Starting sold count" htmlFor="soldBase" error={errors.soldBase}>
                <Input id="soldBase" type="number" min="0" step="1" value={form.soldBase} onChange={(e) => set({ soldBase: e.target.value })} />
                <p className="text-muted-foreground text-xs">
                  Pieces sold before the website and the marketplace sync started counting (for example your Shopee sold figure). The shop shows this number plus every sale since.
                </p>
              </FormField>
              <FormField label="Page URL" htmlFor="slug" error={errors.slug} className="sm:col-span-2">
                <div className="flex items-center">
                  <span className="bg-muted text-muted-foreground border-input flex h-9 items-center rounded-l-md border border-r-0 px-3 text-sm">/products/</span>
                  <Input
                    id="slug"
                    value={form.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      set({ slug: e.target.value });
                    }}
                    className="rounded-l-none"
                  />
                </div>
              </FormField>
              <FormField label="Category" htmlFor="categoryId" error={errors.categoryId}>
                <Select id="categoryId" value={form.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
                  <option value="">No category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField label="Parent SKU (optional)" htmlFor="parentSku" error={errors.parentSku}>
                <Input id="parentSku" value={form.parentSku} onChange={(e) => set({ parentSku: e.target.value })} />
              </FormField>
              <FormField label="Description" htmlFor="description" className="sm:col-span-2">
                <textarea
                  id="description"
                  rows={8}
                  value={form.description}
                  onChange={(e) => set({ description: e.target.value })}
                  className={textareaClass}
                />
              </FormField>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="grid gap-4 p-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <h2 className="font-semibold">Product information</h2>
                <p className="text-muted-foreground text-xs">
                  The master details AI will read to write Shopee, Lazada and website listings. Fill in what you know; for many products at once use Products › Download info sheet.
                </p>
              </div>
              {INFO_FIELDS.map((f) => (
                <FormField key={f.key} label={f.label} htmlFor={f.key} error={errors[f.key]} className={f.rows ? "sm:col-span-2" : undefined}>
                  {f.rows ? (
                    <textarea id={f.key} rows={f.rows} value={form[f.key]} placeholder={f.placeholder} onChange={(e) => set({ [f.key]: e.target.value })} className={textareaClass} />
                  ) : (
                    <Input id={f.key} value={form[f.key]} placeholder={f.placeholder} onChange={(e) => set({ [f.key]: e.target.value })} />
                  )}
                </FormField>
              ))}
            </CardContent>
          </Card>

          <FaqEditor faqs={form.faqs} errors={errors} onChange={(faqs) => set({ faqs })} />

          <Card>
            <CardContent className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold">Variants, prices & stock</h2>
                  <p className="text-muted-foreground text-xs">Each colour/size option is a variant with its own SKU. Prices are per piece in RM.</p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => set({ variants: [...form.variants, emptyVariant()] })}>
                  <Plus />
                  Add variant
                </Button>
              </div>
              {errors.variants && <p className="text-destructive mb-3 text-sm">{errors.variants}</p>}
              <div className="flex flex-col gap-3">
                {form.variants.map((v, i) => {
                  const err = (f) => errors[`variants.${i}.${f}`];
                  return (
                    <div key={v.key} className="rounded-lg border p-3">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                        <FormField label="SKU" error={err("sku")} className="col-span-2">
                          <Input value={v.sku} onChange={(e) => setVariant(v.key, { sku: e.target.value })} />
                        </FormField>
                        <FormField label="Option name" error={err("name")} className="col-span-2 sm:col-span-4">
                          <Input value={v.name} placeholder="e.g. White, 25mm" onChange={(e) => setVariant(v.key, { name: e.target.value })} />
                        </FormField>
                        <FormField label="Price" error={err("price")} className="sm:col-span-2">
                          <Input type="number" min="0" step="0.01" value={v.price} onChange={(e) => setVariant(v.key, { price: e.target.value })} />
                        </FormField>
                        <FormField label="Sale price" error={err("specialPrice")} className="sm:col-span-2">
                          <Input type="number" min="0" step="0.01" value={v.specialPrice} placeholder="Optional" onChange={(e) => setVariant(v.key, { specialPrice: e.target.value })} />
                        </FormField>
                        <FormField label="Stock" error={err("stock")}>
                          <Input type="number" min="0" step="1" value={v.stock} onChange={(e) => setVariant(v.key, { stock: e.target.value })} />
                        </FormField>
                        <FormField label="Weight (g)" error={err("weightG")}>
                          <Input type="number" min="0" step="1" value={v.weightG} placeholder="—" onChange={(e) => setVariant(v.key, { weightG: e.target.value })} />
                        </FormField>
                        {DIMENSIONS.map(([key, label]) => (
                          <FormField key={key} label={`Package ${label} (cm)`} error={err(key)} className={key === "heightCm" ? "col-span-2" : "sm:col-span-2"}>
                            <Input type="number" min="0" step="0.1" value={v[key]} placeholder="—" onChange={(e) => setVariant(v.key, { [key]: e.target.value })} />
                          </FormField>
                        ))}
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <p className="text-muted-foreground text-xs">
                          {v.reserved > 0 && `${v.reserved} reserved by unpaid orders. `}
                          {v.hasPriceTiers && "Has bulk price tiers (kept as is). "}
                          Stock = pieces free to sell. Paid orders not shipped yet are already taken out (see Inventory › Locked for orders). The shop keeps 1 back as a safety buffer.
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={form.variants.length === 1}
                          onClick={() => set({ variants: form.variants.filter((x) => x.key !== v.key) })}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 />
                          Remove
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardContent className="p-5">
              <label className="flex cursor-pointer items-start justify-between gap-4">
                <span>
                  <span className="block font-semibold">Show on shop</span>
                  <span className="text-muted-foreground text-xs">Off = hidden from the public site, but kept here.</span>
                </span>
                <input type="checkbox" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} className="peer sr-only" />
                <span className="relative mt-1 h-6 w-11 shrink-0 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500 peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
              </label>
              <label className="mt-4 flex cursor-pointer items-start border-t pt-4 justify-between gap-4">
                <span>
                  <span className="block font-semibold">Show on Google</span>
                  <span className="text-muted-foreground text-xs">Off = still sold here, but left out of Google Shopping (the Merchant Center feed).</span>
                </span>
                <input type="checkbox" checked={form.showOnGoogle} onChange={(e) => set({ showOnGoogle: e.target.checked })} className="peer sr-only" />
                <span className="relative mt-1 h-6 w-11 shrink-0 rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-500 peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
              </label>
              <FormField label="Product type" error={errors.productType} className="mt-4 border-t pt-4">
                <Select value={form.productType ?? "physical"} onChange={(e) => set({ productType: e.target.value })}>
                  <option value="physical">Physical</option>
                  <option value="digital">Virtual product</option>
                </Select>
              </FormField>
              <p className="text-muted-foreground mt-1.5 text-xs">Virtual product = delivered by email, no shipping charged.</p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <h2 className="font-semibold">Photos</h2>
              <p className="text-muted-foreground mb-3 text-xs">Upload photos, or paste image links (e.g. from Shopee). The first photo is the main one.</p>
              {imageError && <p className="text-destructive mb-2 text-xs">{errors[imageError]}</p>}
              <ul className="flex flex-col gap-2">
                {form.images.map((img, i) => (
                  <li key={img.key} className={cn("flex items-center gap-2 rounded-lg border p-2", errors[`images.${i}`] && "border-red-300 bg-red-50")}>
                    <ImageThumb url={img.url} />
                    <span className="min-w-0 flex-1 truncate text-xs" title={img.url}>
                      {i === 0 && <span className="bg-primary text-primary-foreground mr-1 rounded px-1 py-0.5 text-[10px] font-semibold">MAIN</span>}
                      {img.url}
                    </span>
                    <div className="flex">
                      <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === 0} onClick={() => set({ images: move(form.images, i, -1) })} aria-label="Move up">
                        <ArrowUp />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === form.images.length - 1} onClick={() => set({ images: move(form.images, i, 1) })} aria-label="Move down">
                        <ArrowDown />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="size-7 text-red-600" onClick={() => set({ images: form.images.filter((x) => x.key !== img.key) })} aria-label="Remove photo">
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex gap-2">
                <Input
                  value={newImage}
                  placeholder="https://… or /images/…"
                  onChange={(e) => setNewImage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addImage();
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={addImage}>
                  Add
                </Button>
              </div>
              <UploadButton
                kind="image"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                label="Upload photos"
                onUploaded={(url) => setForm((f) => ({ ...f, images: [...f.images, { key: newKey(), url }] }))}
              />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5">
              <h2 className="font-semibold">Videos</h2>
              <p className="text-muted-foreground mb-3 text-xs">MP4, WebM or MOV, up to 200 MB each. Stored on the website server.</p>
              {errors.videos && <p className="text-destructive mb-2 text-xs">{errors.videos}</p>}
              <ul className="flex flex-col gap-3">
                {form.videos.map((v, i) => (
                  <li key={v.key} className={cn("rounded-lg border p-2", errors[`videos.${i}`] && "border-red-300 bg-red-50")}>
                    <video src={v.url} controls preload="metadata" className="aspect-video w-full rounded-md bg-black" />
                    <div className="mt-2 flex items-center gap-1">
                      <Input
                        value={v.title}
                        placeholder="Title (optional)"
                        aria-label="Video title"
                        onChange={(e) => set({ videos: form.videos.map((x) => (x.key === v.key ? { ...x, title: e.target.value } : x)) })}
                        className="h-8"
                      />
                      <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === 0} onClick={() => set({ videos: move(form.videos, i, -1) })} aria-label="Move up">
                        <ArrowUp />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === form.videos.length - 1} onClick={() => set({ videos: move(form.videos, i, 1) })} aria-label="Move down">
                        <ArrowDown />
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="size-7 text-red-600" onClick={() => set({ videos: form.videos.filter((x) => x.key !== v.key) })} aria-label="Remove video">
                        <Trash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              <UploadButton
                kind="video"
                accept="video/mp4,video/webm,video/quicktime"
                label="Upload video"
                onUploaded={(url, file) => setForm((f) => ({ ...f, videos: [...f.videos, { key: newKey(), url, title: file.name.replace(/\.[^.]+$/, "") }] }))}
              />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col gap-4 p-5">
              <div>
                <h2 className="font-semibold">Marketplace links</h2>
                <p className="text-muted-foreground text-xs">Shown as “Also on” buttons on the product page.</p>
              </div>
              <FormField label="Shopee" htmlFor="shopee" error={errors["marketplaces.shopee"]}>
                <Input id="shopee" value={form.marketplaces.shopee} placeholder="https://shopee.com.my/…" onChange={(e) => set({ marketplaces: { ...form.marketplaces, shopee: e.target.value } })} />
              </FormField>
              <FormField label="Lazada" htmlFor="lazada" error={errors["marketplaces.lazada"]}>
                <Input id="lazada" value={form.marketplaces.lazada} placeholder="https://www.lazada.com.my/…" onChange={(e) => set({ marketplaces: { ...form.marketplaces, lazada: e.target.value } })} />
              </FormField>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="mt-6 flex justify-end gap-2 border-t pt-6">
        <Button variant="outline" asChild>
          <Link to="/system/products">Cancel</Link>
        </Button>
        <Button type="submit" disabled={saving}>
          {saving && <Loader2 className="animate-spin" />}
          {isNew ? "Add product" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

function UploadButton({ kind, accept, multiple, label, onUploaded }) {
  const input = useRef(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");

  async function onFiles(files) {
    setError("");
    for (const file of files) {
      setProgress({ name: file.name, done: 0 });
      try {
        const { url } = await uploadFile(kind, file, (done) => setProgress({ name: file.name, done }));
        onUploaded(url, file);
      } catch (err) {
        setError(`${file.name}: ${err.message}`);
        break;
      }
    }
    setProgress(null);
    input.current.value = "";
  }

  return (
    <div className="mt-3">
      <input ref={input} type="file" accept={accept} multiple={multiple} className="sr-only" tabIndex={-1} onChange={(e) => onFiles([...e.target.files])} />
      <Button type="button" variant="outline" className="w-full" disabled={!!progress} onClick={() => input.current.click()}>
        {progress ? <Loader2 className="animate-spin" /> : <Upload />}
        <span className="truncate">{progress ? `Uploading ${progress.name} · ${Math.round(progress.done * 100)}%` : label}</span>
      </Button>
      {error && <p className="text-destructive mt-2 text-xs">{error}</p>}
    </div>
  );
}

function FaqEditor({ faqs, errors, onChange }) {
  const update = (key, patch) => onChange(faqs.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  return (
    <Card>
      <CardContent className="p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">FAQ</h2>
            <p className="text-muted-foreground text-xs">Questions buyers often ask, with your answers. Add the Bahasa Malaysia version below each one.</p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...faqs, { key: newKey(), question: "", answer: "", questionMs: "", answerMs: "" }])}>
            <Plus />
            Add question
          </Button>
        </div>
        {errors.faqs && <p className="text-destructive mb-3 text-sm">{errors.faqs}</p>}
        {faqs.length === 0 && <p className="text-muted-foreground text-sm">No questions yet.</p>}
        <div className="flex flex-col gap-3">
          {faqs.map((f, i) => (
            <div key={f.key} className="flex flex-col gap-2 rounded-lg border p-3">
              <FormField label={`Question ${i + 1}`} htmlFor={`faq-q-${f.key}`} error={errors[`faqs.${i}.question`]}>
                <Input id={`faq-q-${f.key}`} value={f.question} placeholder="e.g. Does it work with iPhone?" onChange={(e) => update(f.key, { question: e.target.value })} />
              </FormField>
              <FormField label="Answer" htmlFor={`faq-a-${f.key}`} error={errors[`faqs.${i}.answer`]}>
                <textarea id={`faq-a-${f.key}`} rows={3} value={f.answer} onChange={(e) => update(f.key, { answer: e.target.value })} className={textareaClass} />
              </FormField>
              <div className="bg-muted/40 flex flex-col gap-2 rounded-md border border-dashed p-2">
                <p className="text-muted-foreground text-xs font-medium">Bahasa Malaysia (optional)</p>
                <FormField label="Soalan" htmlFor={`faq-qms-${f.key}`} error={errors[`faqs.${i}.questionMs`]}>
                  <Input id={`faq-qms-${f.key}`} lang="ms" value={f.questionMs ?? ""} placeholder="cth. Adakah ia berfungsi dengan iPhone?" onChange={(e) => update(f.key, { questionMs: e.target.value })} />
                </FormField>
                <FormField label="Jawapan" htmlFor={`faq-ams-${f.key}`} error={errors[`faqs.${i}.answerMs`]}>
                  <textarea id={`faq-ams-${f.key}`} lang="ms" rows={3} value={f.answerMs ?? ""} onChange={(e) => update(f.key, { answerMs: e.target.value })} className={textareaClass} />
                </FormField>
              </div>
              <div className="flex justify-end">
                <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === 0} onClick={() => onChange(move(faqs, i, -1))} aria-label="Move up">
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === faqs.length - 1} onClick={() => onChange(move(faqs, i, 1))} aria-label="Move down">
                  <ArrowDown />
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange(faqs.filter((x) => x.key !== f.key))} className="text-red-600 hover:bg-red-50 hover:text-red-700">
                  <Trash2 />
                  Remove
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function ImageThumb({ url }) {
  const [broken, setBroken] = useState(false);
  if (broken || !url) {
    return (
      <div className="bg-muted text-muted-foreground grid size-12 shrink-0 place-items-center rounded-md">
        <ImageOff className="size-4" />
      </div>
    );
  }
  return <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-12 shrink-0 rounded-md border object-cover" />;
}

// Shown on a product that came in from BigSeller (server/src/product-sync.js) and isn't set up yet.
function SetupNotice({ form }) {
  const unpriced = form.variants.filter((v) => v.price === "").map((v) => v.sku).filter(Boolean);
  return (
    <div role="status" className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p className="font-semibold">New from BigSeller</p>
      {form.isActive ? (
        <p>
          {unpriced.length > 0 ? `${unpriced.join(", ")} came in from BigSeller without a price, so shoppers can't buy ${unpriced.length === 1 ? "it" : "them"} yet. Add the price and save.` : "Save to finish setting it up."}
        </p>
      ) : (
        <p>
          Shoppers can't see this product yet. Add the website price, category, photos and description, then turn on “Show on shop” and save. You can save it hidden as often as you like while
          you work on it; the price is only needed to show it on the shop.
        </p>
      )}
    </div>
  );
}
