# smart-tab-groups

A Chrome extension that sorts your open tabs into broad, colour-coded tab groups.

| Group | Colour | Group | Colour | Group | Colour |
| --- | --- | --- | --- | --- | --- |
| Homework | Blue | Social | Pink | Gaming | Purple |
| Coding | Green | Shopping | Orange | Travel | Cyan |
| Entertainment | Red | News | Yellow | Work | Grey |

## Install

You need Node.js 22.18 or later and Chrome 123 or later.

```sh
npm install
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `dist` folder.

## How it sorts

- Tabs are sorted shortly after they load. You can turn this off in the popup and use **Sort this window** instead.
- A new group needs two related tabs by default. A single tab still joins a matching group that is already open, including one you made yourself.
- Pages with no clear topic are left ungrouped, as are pinned tabs.
- Tabs already in a group are never moved. If you take a tab out of a group, it stays out until you press **Sort this window**.
- Every group in a window gets a different colour. If a topic's usual colour is taken, it uses another one. Chrome only has nine group colours, so once all nine are in use no more groups are created.

Topics are worked out from each tab's title and address, entirely on your device. Nothing is sent anywhere.

## Development

```sh
npm run watch      # rebuild when the TypeScript changes
npm run typecheck
npm test
```

To change the topics, sites, keywords or colours, edit [`src/topics.ts`](src/topics.ts).
