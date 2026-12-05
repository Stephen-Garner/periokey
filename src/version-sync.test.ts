import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkInstallerMetadata,
  checkReleaseConfig,
  checkVersionSync,
  parseArgs,
} from "./version-sync.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const script = join(repoRoot, "src", "version-sync.ts");

const CARGO_TOML = `[package]
name = "periokey"
version = "1.2.3"
edition = "2021"

[dependencies]
serde = { version = "1", features = ["derive"] }
`;

const CARGO_LOCK = `version = 4

[[package]]
name = "serde"
version = "9.9.9"

[[package]]
name = "periokey"
version = "1.2.3"
dependencies = [
 "serde",
]
`;

interface Conf {
  version?: string;
  bundle: {
    publisher?: string;
    createUpdaterArtifacts: boolean;
    targets: string[];
    icon: string[];
    macOS?: { minimumSystemVersion?: unknown };
    windows: {
      nsis: {
        installMode: string;
        installerIcon: string;
        uninstallerIcon: string;
        displayLanguageSelector: boolean;
      };
    };
  };
  plugins: {
    updater: {
      pubkey: string;
      endpoints: string[];
      windows: { installMode: string };
    };
  };
}

function makeRepo(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), "periokey-version-sync-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "src-tauri", "icons"), { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "periokey", version: "1.2.3" }),
  );
  writeFileSync(join(dir, "src-tauri", "Cargo.toml"), CARGO_TOML);
  writeFileSync(join(dir, "src-tauri", "Cargo.lock"), CARGO_LOCK);
  copyFileSync(
    join(repoRoot, "src-tauri", "tauri.conf.json"),
    join(dir, "src-tauri", "tauri.conf.json"),
  );
  for (const icon of readConf(dir).bundle.icon) {
    writeFileSync(join(dir, "src-tauri", icon), "icon");
  }
  copyFileSync(
    join(repoRoot, "src-tauri", "Info.plist"),
    join(dir, "src-tauri", "Info.plist"),
  );
  return dir;
}

function readConf(dir: string): Conf {
  const conf: Conf = JSON.parse(
    readFileSync(join(dir, "src-tauri", "tauri.conf.json"), "utf8"),
  );
  return conf;
}

function editConf(dir: string, edit: (conf: Conf) => void): void {
  const conf = readConf(dir);
  edit(conf);
  writeFileSync(
    join(dir, "src-tauri", "tauri.conf.json"),
    JSON.stringify(conf),
  );
}

function runCli(dir: string, args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: dir,
    encoding: "utf8",
  });
}

test("the real repo has matching versions and clean installer metadata", () => {
  assert.deepEqual(checkReleaseConfig(repoRoot), []);
});

test("a clean fixture passes both checks", (t) => {
  const dir = makeRepo(t);
  assert.deepEqual(checkVersionSync(dir), []);
  assert.deepEqual(checkInstallerMetadata(dir), []);
});

test("a Cargo.toml [package] version that differs from package.json fails", (t) => {
  const dir = makeRepo(t);
  writeFileSync(
    join(dir, "src-tauri", "Cargo.toml"),
    CARGO_TOML.replace('version = "1.2.3"', 'version = "1.2.4"'),
  );
  const errors = checkVersionSync(dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /Cargo\.toml \[package\] version 1\.2\.4/);
});

test("a [dependencies] version line cannot stand in for the [package] version", (t) => {
  const dir = makeRepo(t);
  writeFileSync(
    join(dir, "src-tauri", "Cargo.toml"),
    `# version = "1.2.3"
[package]
name = "periokey"
# version = "1.2.3"
edition = "2021"

[dependencies]
version = "1.2.3"
`,
  );
  const errors = checkVersionSync(dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /Cargo\.toml \[package\] version undefined/);
});

test("a Cargo.lock periokey version that differs fails, other packages are ignored", (t) => {
  const dir = makeRepo(t);
  writeFileSync(
    join(dir, "src-tauri", "Cargo.lock"),
    CARGO_LOCK.replace(
      'name = "periokey"\nversion = "1.2.3"',
      'name = "periokey"\nversion = "1.2.0"',
    ),
  );
  const errors = checkVersionSync(dir);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? "", /Cargo\.lock periokey version 1\.2\.0/);
});

test("a Cargo.lock with no periokey entry fails", (t) => {
  const dir = makeRepo(t);
  writeFileSync(
    join(dir, "src-tauri", "Cargo.lock"),
    '[[package]]\nname = "serde"\nversion = "1.2.3"\n',
  );
  assert.match(checkVersionSync(dir)[0] ?? "", /Cargo\.lock periokey version/);
});

test("a literal tauri.conf.json version must match package.json", (t) => {
  const dir = makeRepo(t);
  editConf(dir, (conf) => {
    conf.version = "1.2.3";
  });
  assert.deepEqual(checkVersionSync(dir), []);
  editConf(dir, (conf) => {
    conf.version = "1.0.0";
  });
  assert.match(
    checkVersionSync(dir)[0] ?? "",
    /tauri\.conf\.json version 1\.0\.0 does not match/,
  );
});

test("a relative tauri.conf.json version path is followed and checked", (t) => {
  const dir = makeRepo(t);
  writeFileSync(
    join(dir, "src-tauri", "other.json"),
    JSON.stringify({ version: "2.0.0" }),
  );
  editConf(dir, (conf) => {
    conf.version = "./other.json";
  });
  assert.match(
    checkVersionSync(dir)[0] ?? "",
    /tauri\.conf\.json version 2\.0\.0 does not match/,
  );
});

test("a tauri.conf.json version path that is missing or leaves the project fails", (t) => {
  const dir = makeRepo(t);
  editConf(dir, (conf) => {
    conf.version = "../missing.json";
  });
  assert.match(checkVersionSync(dir)[0] ?? "", /does not exist/);
  editConf(dir, (conf) => {
    conf.version = "../../package.json";
  });
  assert.match(checkVersionSync(dir)[0] ?? "", /points outside the project/);
});

test("a package.json version that is not strict SemVer fails", (t) => {
  for (const bad of ["1.2", "01.2.3", "v1.2.3", "1.2.3-", "1.2.3.4"]) {
    const dir = makeRepo(t);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ version: bad }));
    assert.match(checkVersionSync(dir)[0] ?? "", /not valid SemVer/, bad);
  }
  const dir = makeRepo(t);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ version: "1.2.3-beta.1+build.5" }),
  );
  writeFileSync(
    join(dir, "src-tauri", "Cargo.toml"),
    CARGO_TOML.replace('"1.2.3"', '"1.2.3-beta.1+build.5"'),
  );
  writeFileSync(
    join(dir, "src-tauri", "Cargo.lock"),
    CARGO_LOCK.replace(
      'name = "periokey"\nversion = "1.2.3"',
      'name = "periokey"\nversion = "1.2.3-beta.1+build.5"',
    ),
  );
  assert.deepEqual(checkVersionSync(dir), []);
});

test("a tag must be exactly v plus the version", (t) => {
  const dir = makeRepo(t);
  assert.deepEqual(checkVersionSync(dir, { tag: "v1.2.3" }), []);
  for (const tag of ["v1.2.4", "1.2.3", "v1.2.3-rc"]) {
    assert.match(
      checkVersionSync(dir, { tag })[0] ?? "",
      /does not match v1\.2\.3/,
    );
  }
});

test("parseArgs reads --tag in both forms and rejects bad input", () => {
  assert.deepEqual(parseArgs([]), {});
  assert.deepEqual(parseArgs(["--", "--tag", "v1.0.0"]), { tag: "v1.0.0" });
  assert.deepEqual(parseArgs(["--tag=v1.0.0"]), { tag: "v1.0.0" });
  assert.throws(() => parseArgs(["--tag"]), /needs a value/);
  assert.throws(() => parseArgs(["--tag="]), /needs a value/);
  assert.throws(() => parseArgs(["--tag", "--x"]), /needs a value/);
  assert.throws(() => parseArgs(["--force"]), /unknown argument/);
});

test("the CLI exits 0 when in sync and 1 on mismatch or bad arguments", (t) => {
  const dir = makeRepo(t);
  assert.equal(runCli(dir, []).status, 0);
  assert.equal(runCli(dir, ["--tag", "v1.2.3"]).status, 0);
  assert.equal(runCli(dir, ["--tag=v1.2.3"]).status, 0);
  const mismatch = runCli(dir, ["--tag", "v9.9.9"]);
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /tag v9\.9\.9 does not match v1\.2\.3/);
  assert.equal(runCli(dir, ["--force"]).status, 1);
  assert.equal(runCli(dir, ["--tag"]).status, 1);
  editConf(dir, (conf) => {
    conf.bundle.publisher = "";
  });
  assert.equal(runCli(dir, []).status, 1);
});

function expectInstallerError(
  t: { after: (fn: () => void) => void },
  edit: (conf: Conf) => void,
  pattern: RegExp,
): void {
  const dir = makeRepo(t);
  editConf(dir, edit);
  const errors = checkInstallerMetadata(dir);
  assert.ok(
    errors.some((error) => pattern.test(error)),
    `expected ${String(pattern)} in ${JSON.stringify(errors)}`,
  );
}

test("a perMachine NSIS install mode is rejected", (t) => {
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.windows.nsis.installMode = "perMachine";
    },
    /installMode is not currentUser/,
  );
});

test("a missing installer icon is rejected", (t) => {
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.windows.nsis.installerIcon = "icons/missing.ico";
    },
    /installerIcon icons\/missing\.ico does not exist/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.icon.push("icons/gone.png");
    },
    /bundle\.icon icons\/gone\.png does not exist/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.windows.nsis.uninstallerIcon = "../package.json";
    },
    /uninstallerIcon \.\.\/package\.json points outside src-tauri/,
  );
});

test("a plain http or foreign updater endpoint is rejected", (t) => {
  expectInstallerError(
    t,
    (conf) => {
      conf.plugins.updater.endpoints = [
        "http://github.com/Stephen-Garner/periokey/releases/latest/download/latest.json",
      ];
    },
    /is not https/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.plugins.updater.endpoints = [
        "https://evil.example/Stephen-Garner/periokey/releases/latest.json",
      ];
    },
    /not a PerioKey GitHub release/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.plugins.updater.endpoints = [];
    },
    /endpoints is empty/,
  );
});

test("a pubkey that is not a minisign public key is rejected", (t) => {
  expectInstallerError(
    t,
    (conf) => {
      conf.plugins.updater.pubkey =
        Buffer.from("hello\nworld").toString("base64");
    },
    /not a minisign public key/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.plugins.updater.pubkey = Buffer.from(
        "untrusted comment: minisign public key: ABC",
      ).toString("base64");
    },
    /not a minisign public key/,
  );
});

test("missing publisher and other required metadata are rejected", (t) => {
  expectInstallerError(
    t,
    (conf) => {
      delete conf.bundle.publisher;
    },
    /bundle\.publisher is missing/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.windows.nsis.displayLanguageSelector = true;
    },
    /displayLanguageSelector is not false/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.plugins.updater.windows.installMode = "quiet";
    },
    /updater\.windows\.installMode is not passive/,
  );
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.createUpdaterArtifacts = false;
    },
    /createUpdaterArtifacts is not true/,
  );
});

function pubkeyWithKeyLine(keyLine: string): string {
  return Buffer.from(
    `untrusted comment: minisign public key: 94D30E9D93CA8634\n${keyLine}\n`,
  ).toString("base64");
}

test("a pubkey with a damaged key line is rejected", (t) => {
  const realLine = Buffer.from(
    readConf(repoRoot).plugins.updater.pubkey,
    "base64",
  )
    .toString("utf8")
    .split("\n")[1];
  assert.ok(realLine !== undefined);
  const realKey = Buffer.from(realLine, "base64");
  const damaged = [
    "invalid",
    "RWQ0hsqTnQ7TlGjVXJDIbZNx5bLsmrAAMIE+YVDPVeVNnvF8pPmqZ1Ou!",
    realKey.subarray(0, 41).toString("base64"),
    Buffer.concat([Buffer.from("XX"), realKey.subarray(2)]).toString("base64"),
  ];
  for (const line of damaged) {
    expectInstallerError(
      t,
      (conf) => {
        conf.plugins.updater.pubkey = pubkeyWithKeyLine(line);
      },
      /not a minisign public key/,
    );
  }
  const otherId = Buffer.from(realKey);
  otherId[2] = (otherId[2] ?? 0) ^ 1;
  expectInstallerError(
    t,
    (conf) => {
      conf.plugins.updater.pubkey = pubkeyWithKeyLine(
        otherId.toString("base64"),
      );
    },
    /key ID does not match/,
  );
});

test("a pubkey with a blank line before, between, or after its two lines is rejected", (t) => {
  const [header, keyLine] = Buffer.from(
    readConf(repoRoot).plugins.updater.pubkey,
    "base64",
  )
    .toString("utf8")
    .split("\n");
  assert.ok(header !== undefined && keyLine !== undefined);
  const layouts = [
    `${header}\n\n${keyLine}\n`,
    `${header}\r\n\r\n${keyLine}`,
    `\n${header}\n${keyLine}\n`,
    `${header}\n${keyLine}\n\n`,
  ];
  for (const text of layouts) {
    expectInstallerError(
      t,
      (conf) => {
        conf.plugins.updater.pubkey = Buffer.from(text).toString("base64");
      },
      /not a minisign public key/,
    );
  }
  for (const text of [`${header}\n${keyLine}`, `${header}\r\n${keyLine}\r\n`]) {
    const dir = makeRepo(t);
    editConf(dir, (conf) => {
      conf.plugins.updater.pubkey = Buffer.from(text).toString("base64");
    });
    assert.deepEqual(checkInstallerMetadata(dir), []);
  }
});

test("a Cargo.toml [package] version in single quotes is read like double quotes", (t) => {
  const dir = makeRepo(t);
  writeFileSync(
    join(dir, "src-tauri", "Cargo.toml"),
    CARGO_TOML.replace('version = "1.2.3"', "version = '1.2.3' # literal"),
  );
  assert.deepEqual(checkVersionSync(dir), []);
  writeFileSync(
    join(dir, "src-tauri", "Cargo.toml"),
    CARGO_TOML.replace('version = "1.2.3"', "version = '1.2.4'"),
  );
  assert.match(
    checkVersionSync(dir)[0] ?? "",
    /Cargo\.toml \[package\] version 1\.2\.4 does not match/,
  );
});

test("a SemVer version ending in .json is a version, not a file path", (t) => {
  const dir = makeRepo(t);
  const version = "1.2.3-rc.json";
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "periokey", version }),
  );
  writeFileSync(
    join(dir, "src-tauri", "Cargo.toml"),
    CARGO_TOML.replace("1.2.3", version),
  );
  writeFileSync(
    join(dir, "src-tauri", "Cargo.lock"),
    CARGO_LOCK.replace('version = "1.2.3"', `version = "${version}"`),
  );
  editConf(dir, (conf) => {
    conf.version = version;
  });
  assert.deepEqual(checkVersionSync(dir), []);
});

test("absolute paths in tauri.conf.json are rejected even inside the project", (t) => {
  const dir = makeRepo(t);
  editConf(dir, (conf) => {
    conf.version = join(dir, "package.json");
  });
  assert.match(checkVersionSync(dir)[0] ?? "", /is absolute/);
  const icon = readConf(dir).bundle.icon[0] ?? "";
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.windows.nsis.installerIcon = join(dir, "src-tauri", icon);
    },
    /installerIcon .* is absolute/,
  );
});

test("an in-tree file whose name starts with .. is not treated as outside", (t) => {
  const dir = makeRepo(t);
  writeFileSync(join(dir, "src-tauri", "..installer.ico"), "icon");
  editConf(dir, (conf) => {
    conf.bundle.windows.nsis.installerIcon = "..installer.ico";
  });
  assert.deepEqual(checkInstallerMetadata(dir), []);
});

test("the CLI runs when started through a symlinked folder", (t) => {
  const dir = makeRepo(t);
  const link = join(dir, "linked-src");
  symlinkSync(join(repoRoot, "src"), link, "junction");
  const result = spawnSync(
    process.execPath,
    [join(link, "version-sync.ts"), "--tag", "v9.9.9"],
    { cwd: dir, encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /tag v9\.9\.9 does not match/);
});

test("a bundle without the macOS dmg and app targets is rejected", (t) => {
  for (const target of ["dmg", "app", "nsis"]) {
    expectInstallerError(
      t,
      (conf) => {
        conf.bundle.targets = conf.bundle.targets.filter((x) => x !== target);
      },
      new RegExp(`bundle\\.targets does not include ${target}$`),
    );
  }
});

test("a bundle with no .icns icon is rejected", (t) => {
  expectInstallerError(
    t,
    (conf) => {
      conf.bundle.icon = conf.bundle.icon.filter(
        (icon) => !icon.endsWith(".icns"),
      );
    },
    /bundle\.icon has no \.icns icon for macOS/,
  );
});

test("a missing or malformed macOS minimum version is rejected", (t) => {
  for (const value of [undefined, "", "eleven", "11", 11, "11.0 "]) {
    expectInstallerError(
      t,
      (conf) => {
        conf.bundle.macOS = { minimumSystemVersion: value };
      },
      /bundle\.macOS\.minimumSystemVersion is missing/,
    );
  }
  expectInstallerError(
    t,
    (conf) => {
      delete conf.bundle.macOS;
    },
    /bundle\.macOS\.minimumSystemVersion is missing/,
  );
  const dir = makeRepo(t);
  editConf(dir, (conf) => {
    conf.bundle.macOS = { minimumSystemVersion: "12.3.1" };
  });
  assert.deepEqual(checkInstallerMetadata(dir), []);
});

test("an Info.plist that is missing or gives no microphone reason is rejected", (t) => {
  const missing = makeRepo(t);
  rmSync(join(missing, "src-tauri", "Info.plist"));
  assert.deepEqual(checkInstallerMetadata(missing), [
    "src-tauri/Info.plist does not exist",
  ]);
  const plist = readFileSync(join(repoRoot, "src-tauri", "Info.plist"), "utf8");
  const broken = [
    plist.replace("NSMicrophoneUsageDescription", "NSCameraUsageDescription"),
    plist.replace(/<string>[^<]*<\/string>/, "<string>  </string>"),
    plist.replace(/<string>[^<]*<\/string>/, "<string/>"),
  ];
  for (const text of broken) {
    const dir = makeRepo(t);
    writeFileSync(join(dir, "src-tauri", "Info.plist"), text);
    assert.deepEqual(checkInstallerMetadata(dir), [
      "src-tauri/Info.plist has no NSMicrophoneUsageDescription",
    ]);
  }
});
