import { useState } from 'react';

/**
 * Downloads an authenticated CSV (a plain link would 401): fetches the file as a
 * blob, saves it under `filename`, and frees the blob URL. `busy` while the file
 * is prepared; `error` when it could not be (the page keeps its table).
 * Used by the by-person tables of Tickets, Workday and Productivity.
 */
export function useCsvDownload() {
  const [state, setState] = useState<{ busy: boolean; error: boolean }>({ busy: false, error: false });
  const download = async (fetchCsv: () => Promise<Blob>, filename: string) => {
    setState({ busy: true, error: false });
    try {
      const blob = await fetchCsv();
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } finally {
        URL.revokeObjectURL(url);
      }
      setState({ busy: false, error: false });
    } catch {
      setState({ busy: false, error: true });
    }
  };
  return { ...state, download };
}
