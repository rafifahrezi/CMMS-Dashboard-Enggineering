export function searchParamsToUrlSearchParams(
  raw: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw ?? {})) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) params.set(key, first);
  }
  return params;
}

export function pageHref(
  path: string,
  params: URLSearchParams,
  page: number,
): string {
  const copy = new URLSearchParams(params);
  copy.set("page", String(page));
  return `${path}?${copy.toString()}`;
}

