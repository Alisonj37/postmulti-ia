// Cliente da busca de produto (/api/product-lookup). A chave do provedor fica
// no servidor — aqui só trafega o termo e o resultado normalizado.

import { apiFetch } from "@/lib/apiClient";
import type { ProductCandidate, ProductDetails } from "../../cf-shared/productLookup";

export type { ProductCandidate, ProductDetails } from "../../cf-shared/productLookup";

async function call<T>(query: string): Promise<T> {
  const res = await apiFetch(`/api/product-lookup?${query}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Erro ${res.status}`);
  return data as T;
}

export async function searchProducts(term: string): Promise<ProductCandidate[]> {
  const data = await call<{ products?: ProductCandidate[] }>(`q=${encodeURIComponent(term)}`);
  return data.products || [];
}

export async function getProductDetails(asin: string): Promise<ProductDetails> {
  const data = await call<{ product?: ProductDetails }>(`asin=${encodeURIComponent(asin)}`);
  if (!data.product) throw new Error("Produto não encontrado.");
  return data.product;
}
