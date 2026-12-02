/** 感想页左上角：「感想」「碎碎念」两个标题并排，点了切换 */
export function NotesTitle({ active }: { active: 'notes' | 'mutters' }) {
  return (
    <nav className="title-tabs" aria-label="感想 / 碎碎念">
      <a href="#/notes" aria-current={active === 'notes' ? 'page' : undefined}>
        感想
      </a>
      <a href="#/notes/mutters" aria-current={active === 'mutters' ? 'page' : undefined}>
        碎碎念
      </a>
    </nav>
  )
}
