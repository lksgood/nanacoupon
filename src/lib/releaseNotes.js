import raw from '../../release-notes.json';

// 최신 버전이 맨 위. 형식이 어긋난 항목은 건너뛴다.
export function parseReleases(data) {
  const list = Array.isArray(data?.releases) ? data.releases : [];
  return list
    .filter((r) => r && /^\d+\.\d+\.\d+$/.test(String(r.version)) && Array.isArray(r.changes))
    .map((r) => ({
      version: String(r.version),
      date: String(r.date || ''),
      title: String(r.title || ''),
      changes: r.changes.map(String),
      ...(r.overwrite ? { overwrite: String(r.overwrite) } : {}),
      prs: Array.isArray(r.prs) ? r.prs.map(Number).filter(Number.isFinite) : [],
    }));
}

export const releases = parseReleases(raw);
