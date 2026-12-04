// The Recipes panel: every recipe file in the focused workspace, searchable, with a category
// filter. The worker (library/worker.ts) finds, parses and searches them; this only draws answers.
import {
  atom,
  Button,
  Callout,
  Collapsible,
  EmptyState,
  Field,
  IconButton,
  Input,
  List,
  ListItem,
  on,
  plugin,
  read,
  Row,
  Select,
  set,
  Spinner,
  Stack,
  Switch,
  Text,
  update,
  type PanelContext
} from 'orca'
import { newRecipePath, type LibraryAnswer, type LibraryQuery, type LibraryRow, type LibrarySort } from './protocol'

/** Rows asked for at a time; Show more asks for this many more. */
export const PAGE = 50
/** The category Select's value for no category (Orca refuses an empty option value). */
const ALL = '*'
/** Indexing a large folder the first time can take a while. */
const INDEX_TIMEOUT_MS = 120000

const answer = atom<LibraryAnswer | null>(null)
/**
 * The workspace Orca last said is focused: null for none, undefined when it hasn't said which. Orca
 * names a Git worktree to a panel but not a folder workspace (1.4.287); the worker, which is told,
 * then reads the focused one itself.
 */
const workspaceId = atom<string | null | undefined>(undefined)
const query = atom('')
const category = atom<string | null>(null)
const favoritesOnly = atom(false)
/** Only recipes with markup problems, from the switch in their list. */
const problemsOnly = atom(false)
const sortBy = atom<LibrarySort>('match')
const limit = atom(PAGE)
const loading = atom(true)
const failure = atom<string | null>(null)
/** Something the last action has to say, such as a recipe that is gone. */
const notice = atom<string | null>(null)
/** New recipe: whether its name form is open, the name typed, and why the last try failed. */
const naming = atom(false)
const newName = atom('')
const nameError = atom<string | null>(null)

let latest = 0

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Asks the worker for the current search; an answer to an older ask is dropped. `refocused`: Orca
 * said the focus moved without naming the workspace, so the list starts over if the worker finds
 * another one.
 */
async function refresh(rescan = false, refocused = false): Promise<void> {
  const mine = ++latest
  const shown = read(answer)?.workspace?.id ?? null
  set(loading, true)
  try {
    const input: LibraryQuery = { query: read(query), category: read(category), favorites: read(favoritesOnly), problems: read(problemsOnly), sort: read(sortBy), limit: read(limit), rescan }
    const id = read(workspaceId)
    // Unknown until Orca says: the worker then reads the focused workspace itself.
    if (id !== undefined) {
      input.workspaceId = id
    }
    let next = await plugin.request('library.query', input, { timeoutMs: INDEX_TIMEOUT_MS })
    if (mine !== latest) {
      return
    }
    if (refocused && (next.workspace?.id ?? null) !== shown) {
      set(limit, PAGE)
      set(notice, null)
      next = { ...next, rows: next.rows.slice(0, PAGE) }
    }
    if (read(problemsOnly) && next.state === 'ready' && !next.markupProblemCount) {
      // The last problem was fixed: the switch went with the list, so the filter goes too.
      set(problemsOnly, false)
      void refresh()
      return
    }
    set(answer, next)
    set(category, next.category)
    set(failure, null)
    if (read(workspaceId) === undefined && next.workspace) {
      // Until Orca's workspace event arrives, keep asking about the workspace the worker found.
      set(workspaceId, next.workspace.id)
    }
  } catch (error) {
    if (mine === latest) {
      set(failure, messageOf(error))
    }
  } finally {
    if (mine === latest) {
      set(loading, false)
    }
  }
}

function search(text: string): void {
  set(query, text)
  set(limit, PAGE)
  void refresh()
}

function filter(value: string): void {
  set(category, value === ALL ? null : value)
  set(limit, PAGE)
  void refresh()
}

function showFavorites(on: boolean): void {
  set(favoritesOnly, on)
  set(limit, PAGE)
  void refresh()
}

function showProblems(on: boolean): void {
  set(problemsOnly, on)
  set(limit, PAGE)
  void refresh()
}

function sortList(value: string): void {
  set(sortBy, value === 'rating' ? 'rating' : 'match')
  set(limit, PAGE)
  void refresh()
}

function clear(): void {
  set(query, '')
  set(category, null)
  set(favoritesOnly, false)
  set(problemsOnly, false)
  set(limit, PAGE)
  void refresh()
}

async function open(row: Pick<LibraryRow, 'key' | 'title'>, edit = false): Promise<void> {
  set(notice, null)
  try {
    const result = await plugin.request('library.open', edit ? { key: row.key, edit } : { key: row.key })
    if (!result.opened) {
      set(notice, result.message)
      void refresh()
    }
  } catch (error) {
    set(notice, `${row.title} didn’t open: ${messageOf(error)}`)
  }
}

function startNew(): void {
  set(notice, null)
  set(newName, '')
  set(nameError, null)
  set(naming, true)
}

function cancelNew(): void {
  set(naming, false)
  set(nameError, null)
}

function typeName(text: string): void {
  set(newName, text)
  set(nameError, null)
}

async function create(): Promise<void> {
  const name = read(newName).trim()
  if (!name) {
    set(nameError, 'Type a name for the recipe.')
    return
  }
  try {
    const result = await plugin.request('library.create', { name })
    if (!result.opened) {
      set(nameError, result.message)
      return
    }
    set(naming, false)
    set(newName, '')
    await refresh()
  } catch (error) {
    set(nameError, `The new recipe wasn’t made: ${messageOf(error)}`)
  }
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    on('workspace.changed', ({ context }) => {
      const id = context ? context.workspaceId : null
      if (id === undefined) {
        // A folder workspace: Orca doesn't say which, so the worker reads it.
        set(workspaceId, undefined)
        void refresh(false, true)
      } else if (id !== read(workspaceId)) {
        set(workspaceId, id)
        set(limit, PAGE)
        set(notice, null)
        void refresh()
      }
    }),
    plugin.on('library.changed', ({ workspaceId: changed }) => {
      if (changed === read(answer)?.workspace?.id) {
        void refresh()
      }
    })
  )
  void refresh()
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** `♥ ★★★★☆` for a favorite rated 4: the marks the recipe card sets, before the format. */
export function marksText(row: Pick<LibraryRow, 'rating' | 'favorite'>): string {
  const stars = row.rating ? '★'.repeat(row.rating) + '☆'.repeat(5 - row.rating) : ''
  return [row.favorite ? '♥' : '', stars].filter(Boolean).join(' ')
}

/** Where other recipes link to this one: `Used in 3 recipes`; '' when none do. */
export function usedText(row: Pick<LibraryRow, 'usedIn'>): string {
  return row.usedIn ? `Used in ${plural(row.usedIn, 'recipe')}` : ''
}

function description(row: LibraryRow): string {
  return [marksText(row), row.format, row.archive ? `in ${row.archive}` : '', usedText(row), row.tags.join(', ')].filter(Boolean).join(' · ')
}

function RecipeItem({ row }: { row: LibraryRow }) {
  return <ListItem title={row.title} description={description(row)} icon={row.archive ? 'package' : 'file-text'} onPress={() => open(row)} />
}

function Problems({ a }: { a: LibraryAnswer }) {
  if (!a.problemCount) {
    return null
  }
  const more = a.problemCount - a.problems.length
  return (
    <Collapsible title={`${plural(a.problemCount, 'file')} couldn’t be read`}>
      <Stack gap="xs">
        {a.problems.map((p) => (
          <Text key={p.path} size="xs" muted>
            {p.path}: {p.message}
          </Text>
        ))}
        {more > 0 ? <Text size="xs" muted>and {plural(more, 'more file')}</Text> : null}
      </Stack>
    </Collapsible>
  )
}

/**
 * Recipes whose markup reads other than its author probably meant: closed until opened, each
 * opening in Edit, where the problems are underlined and fixed. Never errors, so never a Callout.
 */
function MarkupProblems({ a }: { a: LibraryAnswer }) {
  if (!a.markupProblemCount) {
    return null
  }
  const more = a.markupProblemCount - a.markupProblems.length
  const count = a.markupProblemCount
  return (
    <Collapsible title={`${count.toLocaleString()} ${count === 1 ? 'recipe has' : 'recipes have'} markup problems`}>
      <Stack gap="xs">
        <Switch label="List only these" checked={read(problemsOnly)} onChange={showProblems} />
        <List label="Recipes with markup problems">
          {a.markupProblems.map((p) => (
            <ListItem key={p.key} title={p.path} description={p.message} icon="file-text" onPress={() => open({ key: p.key, title: p.path }, true)} />
          ))}
        </List>
        {more > 0 ? <Text size="xs" muted>and {plural(more, 'more recipe')}</Text> : null}
      </Stack>
    </Collapsible>
  )
}

function NewRecipeForm() {
  if (!read(naming)) {
    return null
  }
  const name = read(newName)
  const error = read(nameError)
  const where = name.trim() ? `Saved as ${newRecipePath(name)} at the workspace’s top level.` : 'Saved as a .cook file at the workspace’s top level.'
  return (
    <Stack gap="sm">
      <Field label="New recipe" description={where} error={error ?? undefined}>
        <Input label="Recipe name" labelHidden placeholder="Recipe name" value={name} invalid={!!error} onChange={typeName} onSubmit={create} />
      </Field>
      <Row gap="xs" justify="end">
        <Button variant="ghost" size="sm" onPress={cancelNew}>
          Cancel
        </Button>
        <Button size="sm" disabled={!name.trim()} onPress={create}>
          Create
        </Button>
      </Row>
    </Stack>
  )
}

function Notice() {
  const text = read(notice)
  return text ? <Callout tone="warning">{text}</Callout> : null
}

/** Which files a truncated index kept: the first in path order, through the last one named. */
export function truncatedText(a: Pick<LibraryAnswer, 'files' | 'keptThrough'>): string {
  const through = a.keptThrough ? `, through ${a.keptThrough}` : ''
  return `This workspace has more recipe files than the library reads. It reads the first ${a.files.toLocaleString()} by path, folder by folder from A to Z${through}, and leaves out the rest.`
}

export default function Panel() {
  const a = read(answer)
  const busy = read(loading)
  const error = read(failure)
  if (!a) {
    return error ? (
      <Callout tone="danger" title="The recipe library couldn’t load">
        {error}
      </Callout>
    ) : (
      <Spinner label="Finding recipes" />
    )
  }
  if (a.state === 'no-workspace') {
    return <EmptyState icon="folder" title="No workspace open" description={a.message} />
  }
  if (a.state !== 'ready') {
    return <EmptyState icon="warning" title="Can’t list this workspace’s recipes" description={a.message} />
  }
  if (!a.recipes) {
    return (
      <Stack gap="md">
        <Notice />
        {read(naming) ? (
          <NewRecipeForm />
        ) : (
          <EmptyState
            icon="book"
            title="No recipe files in this workspace"
            description="Recipes are .cook, .recipe.json, .paprikarecipe and .paprikarecipes files. New recipe starts a Cooklang file at the workspace’s top level."
          >
            <Button icon="add" onPress={startNew}>
              New recipe
            </Button>
          </EmptyState>
        )}
        <Problems a={a} />
      </Stack>
    )
  }
  const searching = !!read(query).trim()
  const favorites = read(favoritesOnly)
  const filtered = searching || !!a.category || favorites || read(problemsOnly)
  const sortOptions = [
    { value: 'match', label: searching ? 'Best match first' : 'By title' },
    { value: 'rating', label: 'Highest rated first' }
  ]
  const options = [{ value: ALL, label: 'All categories' }, ...a.categories.map((c) => ({ value: c.name, label: `${c.name} (${c.count})` }))]
  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Text size="sm" muted>
          {filtered ? `${a.matched.toLocaleString()} of ${plural(a.recipes, 'recipe')}` : `${plural(a.recipes, 'recipe')} in ${plural(a.files, 'file')}`}
        </Text>
        <Row gap="xs" align="center">
          {busy || a.updating ? <Spinner label={busy ? 'Indexing' : 'Checking for changes'} labelHidden /> : null}
          <IconButton icon="add" label="New recipe" tooltip="Start a new Cooklang recipe" variant="ghost" size="sm" onPress={startNew} />
          <IconButton icon="refresh" label="Re-index" tooltip="Read the workspace’s recipe files again" variant="ghost" size="sm" onPress={() => refresh(true)} />
        </Row>
      </Row>
      <NewRecipeForm />
      <Input label="Search recipes" labelHidden type="search" placeholder="Search recipes" value={read(query)} onChange={search} />
      {a.categories.length ? <Select label="Category" labelHidden value={a.category ?? ALL} options={options} onChange={filter} /> : null}
      <Row gap="sm" align="center" justify="between">
        <Switch label="Favorites" checked={favorites} onChange={showFavorites} />
        <Select label="Order" labelHidden value={read(sortBy)} options={sortOptions} onChange={sortList} />
      </Row>
      <Notice />
      {a.truncated ? <Callout tone="warning">{truncatedText(a)}</Callout> : null}
      {a.rows.length ? (
        <List label="Recipes">
          {a.rows.map((row) => (
            <RecipeItem key={row.key} row={row} />
          ))}
        </List>
      ) : favorites && !searching && !a.category && !read(problemsOnly) ? (
        <EmptyState icon="star" title="No favorites yet" description="Mark a recipe with the heart under its title in the recipe card. Paprika recipes can’t be marked.">
          <Button variant="outline" onPress={() => showFavorites(false)}>
            Show all recipes
          </Button>
        </EmptyState>
      ) : (
        <EmptyState icon="search" title="No recipes match" description="Every word has to match a recipe’s title, categories, ingredients or text.">
          <Button variant="outline" onPress={clear}>
            Clear search
          </Button>
        </EmptyState>
      )}
      {a.matched > a.rows.length ? (
        <Button
          variant="ghost"
          onPress={() => {
            update(limit, (n) => n + PAGE)
            void refresh()
          }}
        >
          {`Show more (${(a.matched - a.rows.length).toLocaleString()} left)`}
        </Button>
      ) : null}
      <Problems a={a} />
      <MarkupProblems a={a} />
    </Stack>
  )
}
