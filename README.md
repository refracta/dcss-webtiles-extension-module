# dcss-webtiles-extension-module

dcss-webtiles-extension-module (DWEM) is a framework designed to extend the functionality of Dungeon Crawl Stone Soup
Webtiles.

This framework hooks into RequireJS, allowing the injection of user code snippets before the Webtiles JavaScript code is
loaded.

# Installation (User)

1. Install a script manager such as [Tampermonkey](https://www.tampermonkey.net)
   or [Greasemonkey](https://www.greasespot.net).
2. Install [Greasy Fork (loader/dwem-base-loader.js)](https://greasyfork.org/ko/scripts/493267-dcss-webtiles-extension-module-loader).

Warning: DWEM is already applied to the CNC server (so you can use the already applied modules directly), and these
steps are for using DWEM on servers where it is not yet applied.

Press **Ctrl+F12** in Webtiles to open Module Manager.

![Module Manager on CNC showing the module list and CNCBanner’s dependencies](docs/images/module-manager.png)

## Custom module loading

Press **Ctrl+F12** to open Module Manager. Enter the URL of a module you trust, choose **Add module**, then **Reload now**.
To remove it, select it in the list, choose **Remove module**, and reload.

If no additional modifications are made, the utility modules posted in this repository, excluding the CNC
server-specific modules, will be loaded by [default](https://github.com/refracta/dcss-webtiles-extension-module/blob/main/loader/dwem-base-loader.js#L81).

# Installation (Webtiles Server)

```html

<script type="text/javascript">
    var socket_server = "{{ socket_server }}";
    localStorage.DWEM_MODULES = ['https://example.org/module1.js', 'https://example.org/module2.js'];
</script>
<script src="https://cdn.jsdelivr.net/gh/refracta/dcss-webtiles-extension-module/loader/dwem-base-loader.js"></script>
```

[Modify](https://github.com/refracta/dcss-server/blob/a92995a8ac4a14c08fcc48483f43c871941607e8/server/scripts/utils/setup-cnc-config.sh#L10) `webserver/templates/client.html` like the code above. You can define the URLs of the modules you want to load by
default in `localStorage.DWEM_MODULES`.

# How to develop Module?

## Testing local changes in Webtiles

From the repository root, start a local server with CORS enabled and caching disabled. Keep it running while you test.

```sh
npx --yes http-server . -a 127.0.0.1 -p 6060 --cors -c-1 --no-dotfiles
```

Open Webtiles in the same browser you use to play. If it asks for permission to access your local network, allow it for the Webtiles site. Reload the page after each edit.

**For a new module**, press **Ctrl+F12** and enter its local URL, for example `http://localhost:6060/modules/basic-module/index.js`. Choose **Add module**, then **Reload now**.

**For a bundled module or the DWEM core**, run this in the browser console on the Webtiles page. The local loader imports the core and resolves relative module paths from your checkout.

```js
localStorage.DWEM_DEBUG_LOADER = 'http://localhost:6060/loader/dwem-core-loader.js';
localStorage.DWEM_DEBUG = 'true';
location.reload();
```

Run this in the same console to switch back to the published loader.

```js
localStorage.removeItem('DWEM_DEBUG');
localStorage.removeItem('DWEM_DEBUG_LOADER');
location.reload();
```

## Defining the Module Class

```javascript
export default class BasicModule {
    static name = 'BasicModule'
    static version = '1.0'
    static author = 'refracta'
    static dependencies = []
    static description = ''

    onLoad() {

    }
}
```

- The `name` and `version` properties are essential attributes required by the DWEM loader to function correctly.
- Module Manager displays the optional `author` string beneath the module name.
- The `dependencies` property specifies the dependencies on other modules. If defined, the DWEM loader will load the
  dependent modules first, then load the current module. (Example: `dependencies = ['Module1', 'Module2:1.0'];`)
- The `description` property allows you to provide a brief description of the module, which can be displayed in the
  module manager.
- The DWEM loader pauses the loading of `RequireJS`, loads itself and the classes of other modules, and then executes
  the `onLoad()` function of each module. In this step, you can define the initialization logic required for each
  module.

# Source remapping

Webtiles defines its chat panel inside the RequireJS `chat` module. To expose the panel’s local `toggle` function, replace `BasicModule.onLoad()` in the example above with this method. [Crawl’s `toggle()` implementation](https://github.com/crawl/crawl/blob/450f85a180ecf73de54242aa2f3663bc6c8ec73b/crawl-ref/source/webserver/static/scripts/chat.js#L128-L143)

```javascript
onLoad() {
    const registry = DWEM.SourceMapperRegistry;
    const exposeToggle = registry.getSourceMapper(
        'BeforeReturnInjection',
        'DWEM.Modules.BasicModule.toggleChat = toggle'
    );
    registry.add('chat', exposeToggle);
}
```

`onLoad()` registers the mapper. When RequireJS runs the `chat` factory, the assignment runs just before its final `return`, where `toggle` is in scope. [Crawl’s `chat` return statement](https://github.com/crawl/crawl/blob/450f85a180ecf73de54242aa2f3663bc6c8ec73b/crawl-ref/source/webserver/static/scripts/chat.js#L230-L236)

After reloading Webtiles with the module enabled, run `DWEM.Modules.BasicModule.toggleChat()` in the browser console to open or close the chat panel.

For a longer example, see how TestModule1 exposes chat functions and how IOHook wraps the message handlers in `client` and `comm`. [TestModule1](modules/test-module1/index.js) · [IOHook](modules/io-hook/index.js)

# Module list

- [`IOHook:1.0`](modules/io-hook) — Run a handler before or after Webtiles sends or receives a message.

  ```js
  DWEM.Modules.IOHook.handle_message.after.addHandler('my-module', ({msg, text}) => {
      if (msg === 'version') console.log(text);
  });
  ```

- [`RCManager:1.0`](modules/rc-manager) — During play, RCManager requests your RC over the game socket with `get_rc` by default. When spectating, it fetches the watched player’s RC for that game version through the RC proxy. Both paths pass the RC text to `onGameInitialize(rcfile)`.

  ```js
  const {RCManager} = DWEM.Modules;
  RCManager.addHandlers('my-module', {
      onGameInitialize: rcfile => {
          // Only a watch request includes the watched player's username.
          const option = RCManager.session.username ? 'my_module_watch' : 'my_module_play';
          this.enabled = RCManager.getRCOption(rcfile, option, 'boolean', false);
      }
  });
  ```

- [`SiteInformation:1.0`](modules/site-information) — Get the player's name during play or spectating.

  ```js
  const site = DWEM.Modules.SiteInformation;
  const player = site.watching ? site.watching_username : site.current_user;
  ```

- [`WebSocketFactory:1.0`](modules/websocket-factory) — Open a second Webtiles connection and read its lobby entries.

  ```js
  const {WebSocketFactory} = DWEM.Modules;
  WebSocketFactory.ready.then(() => {
      const socket = WebSocketFactory.create(({msg, username}) => {
          if (msg === 'lobby_entry') console.log(username);
          if (msg === 'lobby_complete') socket.close();
      });
  });
  ```

  Once Webtiles has saved your login cookie, you can sign in on a second socket as the same user. `login()` requests a replacement cookie and `handle_login_cookie()` saves it for the next connection. [CNCPublicChat example](modules/cnc-public-chat/index.js)

  ```js
  const {WebSocketFactory} = DWEM.Modules;
  const socket = WebSocketFactory.create(data => WebSocketFactory.handle_login_cookie(data));
  socket.onopen = () => WebSocketFactory.login(socket);
  ```

- [`ModuleManager:1.0`](modules/module-manager)
  - Description: This module helps to check and control the loading status of multiple modules.

- [`SoundSupport:0.1`](modules/sound-support)
  - Description: (Beta) This module implements sound effects and (Experimental) BGM in the webtiles environment. You can
    use it by adding a sound pack to the RC configuration.

- [`ConvenienceModule:0.2`](modules/convenience-module)
    - Description: (Beta) This module provides convenience features.

- [`CNCUserinfo:0.1`](modules/cnc-userinfo)
    - Description: (Beta) This module provides advanced CNC user information.

- [`CNCBanner:1.0`](modules/cnc-banner)
    - Description: This module sets the banner for the CNC server.

- [`CNCPublicChat:0.1`](modules/cnc-public-chat)
    - Description: (Beta) This module provides CNC server public chat.

- [`MapPredictor:0.2`](modules/map-predictor)
    - Description: (Beta) Predicts audited fixed-map terrain from the terrain already observed by the client.

# Notes

DWEM is currently in the development and testing phase.
