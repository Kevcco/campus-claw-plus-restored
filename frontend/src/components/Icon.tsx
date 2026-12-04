const paths = {
  home: 'M3 10l9-7 9 7v10H3z M9 20v-7h6v7',
  book: 'M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3z M12 6v15',
  task: 'M8 4H5v17h14V4h-3 M8 3h8v4H8z M8 12l2 2 5-4 M8 18h7',
  chat: 'M4 4h16v12H9l-5 4z M8 8h8 M8 12h5',
  skill: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3 M15 2v3 M9 19v3 M15 19v3',
  plug: 'M8 3v5 M16 3v5 M6 8h12v4a6 6 0 0 1-12 0z M12 18v4',
  account: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21v-2a8 8 0 0 1 16 0v2',
  review: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h5',
  refresh: 'M20 7A9 9 0 1 0 21 15 M20 2v6h-6',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M12 11v6 M12 7h.01',
  settings: 'M4 7h16 M4 17h16 M8 4v6 M16 14v6',
  search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14 M15 15l6 6',
} as const
export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg className="ui-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={paths[name]} /></svg>
}
