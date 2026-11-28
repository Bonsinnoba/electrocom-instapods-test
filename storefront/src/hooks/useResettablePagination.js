import { useCallback, useState } from 'react';

/** Reset the count whenever the search/filter key changes, including changes back. */
export function useResettablePagination(key, pageSize) {
  const [page, setPage] = useState(() => ({ key, count: pageSize }));
  // React discards this render and retries before painting the new filter results.
  if (page.key !== key) setPage({ key, count: pageSize });
  const visibleCount = page.key === key ? page.count : pageSize;
  const showMore = useCallback(() => {
    setPage(previous => ({ key, count: (previous.key === key ? previous.count : pageSize) + pageSize }));
  }, [key, pageSize]);
  return [visibleCount, showMore];
}
