import { Router } from "express";
import { prisma } from "../db.js";

export const categoriesRouter = Router();

/** Flat list with active product counts, for filters and the home page. */
export async function listCategories() {
  const categories = await prisma.category.findMany({
    orderBy: { id: "asc" },
    include: { _count: { select: { products: { where: { isActive: true } } } } },
  });
  return categories.map((c) => ({
    id: c.id,
    parentId: c.parentId,
    name: c.name,
    slug: c.slug,
    productCount: c._count.products,
  }));
}

// GET /api/categories
categoriesRouter.get("/", async (_req, res) => {
  res.json(await listCategories());
});
