interface Citation {
  locator: string;
  title: string;
  /** Empty when it is not on the web, such as a book. */
  url: string;
  /** Empty when it is only cited, without copying its data. */
  license: string;
}

/** Where a page of these is, from the address of the source. */
const PAGES: Record<string, string> = { Wikidata: 'wiki/', Pleiades: 'places/' };

export function Citations({ citations }: { citations: readonly Citation[] }) {
  return (
    <ul>
      {citations.map(({ locator, title, url, license }) => {
        const page = PAGES[title];
        return (
          <li key={title + locator}>
            {url ? <a href={page ? `${url}${page}${locator}` : url}>{title}</a> : title}
            {license && ` (${license})`}
            {locator && `: ${locator}`}
          </li>
        );
      })}
    </ul>
  );
}
