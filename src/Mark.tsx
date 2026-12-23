export function Mark({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <rect x="2" y="3" width="11" height="11" rx="2.2" transform="rotate(-9 7.5 8.5)" fill="#d9ead3" />
      <rect x="11" y="9" width="11" height="11" rx="2.2" transform="rotate(7 16.5 14.5)" fill="#f8d7de" />
      <rect x="5.5" y="10" width="11" height="11" rx="2.2" fill="#fbe9b2" stroke="#241c33" strokeOpacity=".14" />
    </svg>
  )
}
