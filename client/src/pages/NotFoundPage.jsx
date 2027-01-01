import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

export function NotFoundPage() {
  const t = useT();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
      <p className="text-primary text-sm font-semibold">404</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">{t("Page not found")}</h1>
      <p className="text-muted-foreground mt-3">{t("The page you're looking for doesn't exist or the product is no longer listed.")}</p>
      <Button asChild className="mt-8">
        <Link to="/products">{t("Browse products")}</Link>
      </Button>
    </div>
  );
}
