export const appBasePath = import.meta.env.BASE_URL === "/" ? "" : import.meta.env.BASE_URL.replace(/\/$/, "");

export function withBasePath(path: string) {
  if (!appBasePath) return path;
  return `${appBasePath}${path.startsWith("/") ? path : `/${path}`}`;
}
