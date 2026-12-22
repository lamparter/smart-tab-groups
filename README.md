# smart-tab-groups

A Chrome extension that sorts your open tabs into colour-coded groups for each of your projects, using AI that runs on your device.

## Install

You need Node.js 22.18 or later and Chrome 123 or later.

```sh
npm install
npm run build
```

The first build downloads a 23 MB language model ([all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2), Apache-2.0) and checks it against a known checksum.

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `dist` folder.

## How it sorts

It tries the surest evidence first:

1. **Your own list.** Projects you describe under **My projects** in the popup, such as `Garden: raised beds, rhs.org.uk`.
2. **Addresses.** GitHub, GitLab, Vercel, Netlify, Cloudflare Pages, Figma, Trello, Linear, Jira and Firebase addresses name the project, so a repository and its deployment share a group.
3. **Names in titles.** A page called "Fix smart-tab-groups build" joins that project.
4. **Meaning.** The language model compares titles, so documentation and research can join the project they are about. It also makes a new group when three or more pages share a subject.
5. **Broad topics.** Whatever is left goes to Homework, Entertainment, Social, Shopping, News, Gaming, Travel or Work.

Pages with no clear place are left ungrouped.

Tabs are sorted shortly after they load, and whenever you click the extension's button. The popup that opens has the settings, and a **Sort this window** button.

Pressing **Sort this window** is more thorough. It looks again at every tab in the groups the extension made, including tabs you added yourself, and takes out any that clearly do not belong.

### What it leaves alone

- A new group needs two related tabs by default. A single tab still joins a matching group that is already open.
- When a group it made is down to one tab, that tab is ungrouped, unless you have set groups to start at one tab.
- Groups made by you or by other extensions, such as Claude, are never renamed, recoloured or dissolved. Tabs are only added to one if its name is exactly that of a topic or project, such as Homework, and never to one called Claude.
- Pinned tabs are not moved. Neither are tabs you put in a group yourself, unless you press **Sort this window**.
- Tabs the extension put in a broad group can move to a more specific one, so Travel can become Japan as you open more pages. Clicking the extension's button also corrects tabs it put in the wrong project.
- If a tab the extension grouped goes to a page that clearly belongs elsewhere, such as from Sparx Maths to YouTube, it leaves the group. It stays if the new page is unclear.
- If you take a tab out of a group, it stays out until it shows a different site or you click the extension's button.
- If you rename a project's group, the new name is remembered.

### Colours

Every group the extension makes gets a colour that no other group in the window has. Topics have fixed colours, and a project aims for the same colour each time. Chrome only has nine group colours, so once all nine are in use no more groups are created.

### Gemini Nano

Turning on **Use Gemini Nano** in the popup lets [Chrome's built-in model](https://developer.chrome.com/docs/ai/get-started) place tabs that are still unclear and give better names to groups made from a shared subject. Its choices are checked against the fast model, and refused if the tab has nothing in common with the group. It works in the background after the fast sort.

It uses a lot of power, so by default it only runs while your computer is plugged in. It also waits for a quiet moment with at least three unclear tabs, and asks about each tab once. Pressing **Sort this window** in the popup makes it look again straight away.
Chrome downloads the model once, and needs 22 GB of free space and a fairly powerful computer.

## Privacy

Titles and addresses are only processed on your device, and the extension's security policy blocks it from connecting to anything else. It stores your settings, the names of up to 100 recent projects, and the names and colours of up to 50 groups it made in Chrome's local extension storage.

## Development

```sh
npm run watch      # rebuild when the TypeScript changes
npm run typecheck
npm test
```

- [`src/topics.ts`](src/topics.ts): broad topics, with their sites, keywords and colours
- [`src/pages.ts`](src/pages.ts): how projects are recognised from addresses and titles
- [`src/assign.ts`](src/assign.ts): the order of evidence above
- [`src/similarity.ts`](src/similarity.ts): how alike two pages must be, checked by [`test/accuracy.test.ts`](test/accuracy.test.ts)
