// The mesh's file: read whole by its owner, its settings handed on by the runtime; the front door also read off the
// config the runtime hands out whole (meshApi.config()), so a module counts by that key.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    { module: "mesh/peers", names: ["readPeers"] },
    { module: "mesh", names: ["readMeshSettings", "meshSelf", "meshCardState"] },
    { module: "mesh/index", names: ["readMeshSettings", "meshSelf", "meshCardState"] },
    // Read off the config or the mesh's API object handed in (mesh.self().label, config.self.label, settings().loginKinds).
    { access: /\.frontDoor\b/, key: "frontDoor" },
    { access: /\bself(?:\(\))?\??\.label\b/, key: "self.label" },
    { access: /\.loginKinds\b/, key: "loginKinds" },
    { access: /\.sync\??\.settings\b/, key: "sync.settings" },
    { access: /\.sync\??\.themes\b/, key: "sync.themes" },
    { access: /\.sync\??\.extensions\b/, key: "sync.extensions" },
    { access: /\.sync\??\.logins\b/, key: "sync.logins" },
    // Whether the mesh shares logins, as the ChatGPT row's service decides it, handed on to the Keys tab.
    { module: "openai-login", names: ["defaultMeshSharesLogins"] },
  ];
