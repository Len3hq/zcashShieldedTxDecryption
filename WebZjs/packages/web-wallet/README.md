# WebZjs Web Wallet (@chainsafe/webzjs-web-wallet)

This package contains the browser wallet UI for WebZjs. It is a React application bundled with Parcel and intended to be run via the Yarn workspaces in the `WebZjs` monorepo.

The wallet talks to the Zcash network through the `@chainsafe/webzjs-wallet` library and is typically used together with the WebZjs Zcash Snap for MetaMask.

## Development

From the `WebZjs` root:

```bash
yarn install
# Start the web wallet (and Snap) in development mode
yarn web-wallet:dev
```

This runs the dev server defined in this package (`node server.js`) and starts the Snap workspace in watch mode. The web wallet will usually be available on `http://localhost:3000`.

You can also run the package directly:

```bash
cd WebZjs/packages/web-wallet
yarn install
yarn dev
```

## Building

To create a production build of the web wallet:

```bash
cd WebZjs/packages/web-wallet
yarn build
```

This runs `parcel build index.html --dist-dir dist` and outputs a static build in the `dist` directory.

## Related Packages

- `@chainsafe/webzjs-wallet` – core WebAssembly/Zcash wallet logic
- `@chainsafe/webzjs-keys` – key utilities
- `@chainsafe/webzjs-zcash-snap` – MetaMask Snap integration
