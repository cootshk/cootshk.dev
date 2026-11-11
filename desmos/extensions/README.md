# Extensions

Each extension is a folder in here named after its id:

```
extensions/
  matrices/
    index.js      the hooks
    index.css     optional; injected before they run
```

A bigger one can be several scripts - see _Splitting one across several files_.

## Adding an extension

- make `<id>/index.js` and hand an object to `extension()`
- add it to `../extensions.json` - nothing is loaded that isn't declared there
- give it an `index.css` and set `"css": true` if it draws anything

`"file"` overrides the script's name and `"css"` can name a stylesheet other than
`index.css`; both are resolved inside the extension's own folder.

## Splitting one across several files

`"file"` also takes a list, for an extension that has outgrown a single script:

```json
"settings": {
    "file": ["index.js", "tabs/extensions.js", "tabs/themes.js"]
}
```

They run in the order they are named, so a later file may reach for whatever an
earlier one registered - `extensions/settings` is the worked example: `index.js`
calls `extension()` and the files in `tabs/` hand themselves to the
`Extensions.settings.tab()` that leaves behind. One `extension()` call between
them all: the list is one extension in several files, not several extensions.

That ordering is the only thing a later file may lean on. Everything else is the
usual race - another extension is only certainly registered once a hook is
running, never at the top level.

## Patching the Desmos bundle

Put a `patches` list in the object you hand to `extension()`. Each patch is
`{ match, replace }`, applied to the bundle in order:

```js
extension({
    id: "matrices",
    patches: [
        {
            match: /\i\.includes\(\i\)\|\|(?=\i\.restrictedFunctions)/g,
            replace: "",
            count: 1
        }
    ]
});
```

- `\i` expands to one JavaScript identifier, `(?:[A-Za-z_$][\w$]*)`. Desmos' minified
  names change with every build, so never write them out.
- `replace` is a `String.replace` replacement: `$1`, `$2`, `$<name>` and `$&` put the
  captured pieces back. A function works too. Every occurrence is replaced, whether the
  match is a regex written `/g` or not, and whether it is a regex or a plain string.
- A patch that matches nothing throws, and the extension is dropped for that load - it
  will not silently half-apply itself to a build that moved on.
- `count` asserts how many times the pattern appears. `count: 1` is the usual "this had
  better be the only place" check.

`source(js, ctx)` is still there for anything this can't express, and runs after the
patches.

Writing one of these against a minified build is easier with the **Patch Helper**: turn
that extension on and a tab of its own appears next to Examples, with a match and a replace
box over a diff of what the patch would do to the bundle. It compiles the pattern with the
loader's own `canonicalizeMatch`, so `\i` and the implied `/g` behave exactly as they will
in a real patch, and it shows every match with the bundle either side of it - which is how
a pattern that is looser than it looks gives itself away. Turn _Regex_ off and the box is
the literal string a `match` written as one would be, found everywhere it occurs - each of
them a place the patch would change, just as `count` counts them.

### Calling back from patched code

`$self` in a string `replace` expands to `window.Extensions.<id>`, this extension's own
object, so patched-in code can call the extension:

```js
extension({
    id: "matrices",
    worker: ["describe"],
    describe(type) { ... },
    patches: [{ match: /.../, replace: "$1($self.describe($2))" }]
});
```

Desmos compiles expressions in a Worker, and code patched into the compiler runs there,
where this window and its `Extensions` do not exist. `worker` names the members the worker
needs. The loader writes them, as source, to the front of Desmos' worker as that worker's own
`Extensions.<id>`, so `$self` works on either side. They are copied as text, so a function
has to stand on its own: nothing it closed over comes along, and it reaches its neighbours
through `this`. `$self` only exists in the worker once Desmos has started it, so call it
from inside a function, not from top-level bundle code. `logInternalErrors` is the worked
example.

## Drawing UI

Desmos owns the whole document, so an extension that wants to show something
builds it out of what Desmos put there - stylesheet included. An `index.css`
declared with `"css": true` is fetched with the script and injected before any of
the extension's code runs, so whatever it draws is styled the moment it appears.
Write it against Desmos' own theme variables (`--dcg-custom-text-color`,
`--dcg-custom-background-color`, `--dcg-custom-border-color`, `--dcg-accent-color`
and friends, all with fallbacks) and it will follow the calculator rather than
stand apart from it. `extensions/settings/index.css` is the worked example.

A stylesheet cannot be `<link>`ed: the proxy rewrites every href it is handed, so
the text is fetched through `local.fetch` and injected. That is also why a missing
one is only logged - the extension still runs, just unstyled.

The rest of the toolkit is on `window.__desmosExt.ui` (see `../ui.js`), which
every hook that runs after the swap can reach.

The easy way in is a `ui` hook, which gets a container on the extension's own
card in the Extensions tab (the saved-graphs modal, next to "Examples"):

```js
extension({
    id: "matrices",
    ui(root, data) {
        const ui = window.__desmosExt.ui;
        ui.el(
            root,
            null,
            ui.el(
                "label",
                {},
                ui.el("input", { type: "checkbox" }),
                " Auto-transpose"
            )
        );
    }
});
```

`ui` runs in this window like every other hook, so it is ordinary code - close
over whatever you like; `data` is whatever `setup()` returned. Only a running
extension has a panel - there is nothing to configure about one that is switched
off.

For anything that isn't a settings panel, patch Desmos to call
`window.__desmosExt.ui.mount("<name>", el, data)` wherever you want the UI, and
fill that slot from `main()`:

```js
window.__desmosExt.ui.slot("my-panel", (root, data) => {
    root.textContent = "hello";
    return () => {}; // optional teardown, run when Desmos unmounts the element
});
```

`data` is optional, and carries whatever the patched call site can reach and the
renderer cannot - a component's props, say. The tabs below are handed the
my-graphs modal's controller that way.

The rest of `ui` - `el`, `css` (for styling that has to be computed), the
extension list, the toggles, `dirty`/`reload` - is documented at the top of
`../ui.js`.

## A code box

`window.__desmosExt.monaco` (see `../monaco.js`) is Monaco - the editor out of VS
Code - loaded once and shared, because two copies is two loads: a second
`loader.js` brings its own module registry and runs the whole editor again.

```js
const monaco = window.__desmosExt.monaco;
monaco.warm(); // a load is probably coming; start it when idle
const api = monaco.api(); // the api if it is already here, null until then
if (!api) monaco.load().then(draw, fallback); // and the load itself
```

Nothing is fetched until the first `warm()` or `load()`. It comes from a CDN, so
`load()` can reject and `api()` can stay null forever: give the box something to
fall back on - both `extensions/lua` and the Themes tab fall back to a textarea,
so that a page broken by a theme is still a page the theme can be deleted from.

One thing it does on everyone else's behalf: Monaco's `loader.js` installs an AMD
`define` with a truthy `.amd` and leaves it there, and a UMD module evaluated
afterwards takes the AMD branch and loses its export. That is not hypothetical -
it is how DesModder came to report `moo.keywords is not a function`, its bundle
carrying moo's UMD wrapper verbatim and its script being evaluated whenever the
release zip happens to arrive. `monaco.js` takes `.amd` off the moment the loader
lands, before editor.main is even requested, and puts `require` back when the load
finishes. `node desmos/monaco.test.js` is the regression test.

## Tabs in the saved-graphs modal

`extensions/settings` owns the tabs next to "Examples", and anything its manifest
entry lists after `index.js` can add one:

```js
Extensions.settings.tab({
    key: "myTab", // the tab id, CSS class and translation key are built from this
    label: "My Tab", // the heading
    render: (root, controller) => {}, // the body; may return a teardown, like any other slot
    when: () => true, // optional - leave the tab out when this is false
    main: () => {}, // optional - work that has to happen whether the tab is opened or not
    opening: () => {} // optional - the modal has been opened; this tab may be next
});
```

Call it at the top level of the file: the manifest's `file` order is the tab
order, and the registry is read once, when the bundle is patched.

A tab's `main` is the settings extension's own `main()` shared out, which is
also where a tab fills slots elsewhere in the modal - `tabs/savedGraphs.js`
uses it for the Upload Graph button beside "New Graph".

`opening` runs when any tab of ours is drawn, which is to say when the modal is
opened: a head start for a tab with something slow to fetch, while its heading
is still being read. `tabs/themes.js` asks for Monaco there, so that clicking
Themes draws the editor instead of a textarea that is replaced a second later.
It runs on every open, so make it cheap the second time.

`id` in place of `label` takes over a tab Desmos already has, by naming the id
Desmos itself uses - the heading and the label are already there, so only the
body is ours. That is what `settings/tabs/savedGraphs.js` does with
`"my-graphs"`, which logged out is a pitch for an account this site has no way
of giving anyone.

## Fetching your own files

Desmos runs in this document, which means the proxy's bootstrap has patched
`fetch` and the `src`/`href` setters by the time `main()` and `ready()` run:
anything root-relative it is handed picks up the `/_/desmos` prefix and goes to
desmos.com. For a file of this site's own, use `ctx.fetch` (in `setup`) or
`window.__desmosExt.fetch` (after the swap). See `../local.js`.

Requests that _should_ be rewritten - a third-party host that needs the proxy for
CORS, say - want the ordinary `fetch`; `extensions/oneko` and
`extensions/desmodder` both rely on that.

## What decides which extensions load

Two lists, added together:

- a **base** - `?ext=` when the address has one, otherwise the toggles in the
  Extensions tab over the manifest's `defaultExtensions`
- whatever the **open graph** asks for, from the `forcePlugins` its Saved Graphs
  metadata names

So opening a graph brings along what it was drawn with, and a graph can add an
extension but never take one away. An id in both lists is loaded once. The base
wins where the two disagree - a version pinned in the address bar (`?ext=`
takes `id@arg`, and so does `forcePlugins`) is not overruled by a graph that
names the same extension plainly - but a base entry with no argument still
takes the graph's.

Reading that list has to happen before anything loads, so it does not go
through `Calc`: `desmos.js` reads the graph out of the page it already fetched
(`<body data-load-data>`, or the `stateUrl` it points at) and finds the hidden
`.dcg` folder there. `settings/tabs/savedGraphs.js` writes that folder and owns
the metadata; the two are a pair.

An uploaded `.dcg` is the same story, which is why "Upload Graph" reloads the
page rather than opening the file where it stands - an extension cannot be
started once the calculator is running. The file has no address to be fetched
back from, so it waits out the reload in IndexedDB (`desmos-uploads`), still
gzipped and still bytes, and `desmos.js` reads `forcePlugins` straight off its
metadata. A file written for another calculator navigates to that one, the way
an example belonging elsewhere does.

`sessionStorage` is the obvious place for that and the wrong one. It is about
five megabytes per origin with no way to ask for more, and it holds strings, so
the file has to go through base64 and grow by a third on the way. Desmos caps a
graph at 5MB, but keeps up to a hundred of them in the undo stack: a six
thousand expression graph with a full stack behind it is a 4.5MB file and 6MB of
base64, which does not fit. IndexedDB takes the bytes as they are and is bounded
by free disk instead. If it is unavailable the file opens in place, without the
extensions it asks for - better than not opening.

`forceEnabled: true` pins an extension on regardless: its toggle is locked, and
neither `?ext=` nor a graph gets a say. It is for extensions that the UI itself
depends on.

### Saying no to a graph

An extension the graph requires shows as on in the Extensions tab, because it
is, and carries a "Required by graph" line. Those switches start greyed out -
the tab says "This graph requires certain extensions." and puts an "Unlock"
button beside Apply - since a graph asking for what it needs to draw correctly
is the ordinary case, not something to switch off by accident. Unlock frees
them and becomes "Reset", which puts them back; switching one off and pressing
"Apply and Reload" is how someone refuses.

That answer is remembered as `localOverrideForcedPlugins.<hash>` in
`localStorage`, against that one graph - so the same extension still arrives
with the next graph that wants it. A later visit to the refused graph says
"Ignoring graph-forced plugins." with an Undo beside it, which drops the key and
reloads.

Nothing is written unless a toggle actually turned something down; applying
after an unrelated change leaves the graph's list working.

## Toggles are a draft

`ui.setEnabled()` only moves a switch. Nothing is written down until
`ui.apply()` - "Apply and Reload" - which saves _every_ toggle, not just the
flipped ones, and reloads onto them. `?ext=` is dropped from the address as it
goes, since it would otherwise win again and the toggles would not have meant
anything.

That is what makes `ui.unlock()` safe. While `?ext=` is deciding, the toggles
show what is running and are read-only; the "Unlock" link next to that notice
makes them editable, so an address can be examined and adjusted without quietly
rewriting what the next visit loads.
