/**
 * commands.js
 * ═══════════════════════════════════════════════════════════
 * Motor de comandos: parser, ejecutor y lógica de cada
 * comando Linux simulado. Cada comando retorna:
 *   { output: string[], color: string, error: bool }
 * ═══════════════════════════════════════════════════════════
 */

// ─────────────────────────────────────────────────────────
// ESTADO GLOBAL DEL SISTEMA (variables de entorno simuladas)
// ─────────────────────────────────────────────────────────
const sysState = {
  internet: true,          // Conectividad de red (toggle con 'net off/on')

  // Paquetes APT
  aptListUpdated: false,
  installedPackages: new Set(['bash', 'coreutils', 'grep', 'sed', 'awk', 'curl', 'wget']),
  availablePackages: {
    vim:  { desc: 'Vi IMproved - enhanced vi editor', size: '1.4MB', version: '9.0' },
    nano: { desc: 'small, friendly text editor inspired by Pico', size: '680kB', version: '7.2' },
    htop: { desc: 'interactive processes viewer', size: '240kB', version: '3.2.2' },
    git:  { desc: 'fast, scalable, distributed revision control system', size: '2.8MB', version: '2.39.2' },
    curl: { desc: 'command line tool for transferring data with URL syntax', size: '400kB', version: '7.88.1' },
    wget: { desc: 'retrieves files from the web', size: '360kB', version: '1.21.3' },
    python3: { desc: 'interactive high-level object-oriented language', size: '14MB', version: '3.11.2' },
    nginx: { desc: 'high performance web server', size: '1.1MB', version: '1.22.1' },
    openssh: { desc: 'secure shell client and server', size: '1.6MB', version: '9.2' },
    tree: { desc: 'displays an indented directory tree in color', size: '42kB', version: '2.1.0' }
  },

  // Procesos simulados
  processes: [
    { pid: 1,    ppid: 0,    user: 'root',   cpu: 0.0, mem: 0.1, cmd: '/sbin/init' },
    { pid: 2,    ppid: 1,    user: 'root',   cpu: 0.0, mem: 0.0, cmd: '[kthreadd]' },
    { pid: 100,  ppid: 1,    user: 'root',   cpu: 0.1, mem: 1.2, cmd: '/usr/sbin/sshd' },
    { pid: 200,  ppid: 1,    user: 'root',   cpu: 0.0, mem: 0.5, cmd: '/usr/sbin/cron' },
    { pid: 500,  ppid: 1,    user: 'root',   cpu: 0.0, mem: 2.1, cmd: '/usr/lib/systemd/systemd' },
    { pid: 700,  ppid: 500,  user: 'root',   cpu: 0.0, mem: 0.3, cmd: '/usr/sbin/rsyslogd' },
    { pid: 1000, ppid: 1,    user: 'alumno', cpu: 0.2, mem: 3.4, cmd: '/bin/bash' },
    { pid: 1001, ppid: 1000, user: 'alumno', cpu: 0.0, mem: 0.2, cmd: 'ps aux' }
  ],

  // Cron jobs simulados
  cronJobs: [],

  // Tareas 'at' programadas
  atTasks: [],

  // Variables de entorno del shell
  envVars: {
    HOME: '/home/alumno',
    USER: 'alumno',
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    SHELL: '/bin/bash',
    LANG: 'es_UY.UTF-8',
    TERM: 'xterm-256color',
    DEBIAN_FRONTEND: 'noninteractive'
  }
};

// ─────────────────────────────────────────────────────────
// PARSER DE COMANDOS
// ─────────────────────────────────────────────────────────

class CommandParser {

  /**
   * Parsea una línea de comando completa.
   * Maneja: pipes (|), redirecciones (>, >>), cadenas (&&, ;)
   * Retorna array de { cmd, args, redirect }
   */
  static parse(line) {
    line = line.trim();
    if (!line) return [];

    const pipeline = [];

    // Detectar redirecciones al final del comando
    const redirectMatch = line.match(/^(.*?)\s*(>>|>)\s*(.+)$/);
    let redirect = null;
    let cmdPart = line;

    if (redirectMatch) {
      cmdPart = redirectMatch[1].trim();
      redirect = { op: redirectMatch[2], target: redirectMatch[3].trim() };
    }

    // Dividir por pipes
    const parts = cmdPart.split('|').map(p => p.trim()).filter(Boolean);

    for (const part of parts) {
      const tokens = this._tokenize(part);
      if (tokens.length === 0) continue;
      pipeline.push({
        cmd: tokens[0].toLowerCase(),
        args: tokens.slice(1),
        redirect: parts.length === 1 ? redirect : null  // redirect solo en último
      });
    }

    return pipeline;
  }

  /**
   * Tokeniza respetando comillas simples y dobles.
   */
  static _tokenize(str) {
    const tokens = [];
    let current = '';
    let inSingle = false, inDouble = false;

    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === "'" && !inDouble) { inSingle = !inSingle; continue; }
      if (c === '"' && !inSingle) { inDouble = !inDouble; continue; }
      if (c === ' ' && !inSingle && !inDouble) {
        if (current) { tokens.push(current); current = ''; }
        continue;
      }
      current += c;
    }
    if (current) tokens.push(current);
    return tokens;
  }

  /** Extrae flags de los args (p.ej. -la → [l, a]) */
  static getFlags(args) {
    const flags = new Set();
    const rest = [];
    for (const arg of args) {
      if (arg.startsWith('--')) {
        flags.add(arg.slice(2));
      } else if (arg.startsWith('-') && arg.length > 1) {
        for (const c of arg.slice(1)) flags.add(c);
      } else {
        rest.push(arg);
      }
    }
    return { flags, rest };
  }
}

// ─────────────────────────────────────────────────────────
// EJECUTOR DE COMANDOS
// ─────────────────────────────────────────────────────────

class CommandExecutor {

  /**
   * Ejecuta una línea de comando completa.
   * Retorna array de líneas de salida con colores.
   */
  static async execute(line, user) {
    const pipeline = CommandParser.parse(line);
    if (pipeline.length === 0) return [];

    // Manejar comandos encadenados con &&
    if (line.includes(' && ')) {
      return this._executeChain(line.split(' && '), user);
    }
    if (line.includes(' ; ')) {
      return this._executeChain(line.split(' ; '), user);
    }

    // Ejecutar pipeline de pipes
    let output = [];
    let pipeInput = null;

    for (let i = 0; i < pipeline.length; i++) {
      const { cmd, args, redirect } = pipeline[i];
      const result = await this._runCommand(cmd, args, user, pipeInput);

      if (i < pipeline.length - 1) {
        // No es el último: pasar output como input al siguiente
        pipeInput = result.map(l => l.text || l).join('\n');
      } else {
        // Es el último: manejar redirección si existe
        if (redirect) {
          const text = result.map(l => (typeof l === 'string' ? l : l.text || '')).join('\n') + '\n';
          const writeResult = vfs.writeFile(
            vfs.resolvePath(redirect.target),
            text,
            redirect.op === '>>',
            user
          );
          if (!writeResult.ok) {
            output.push({ text: `bash: ${writeResult.err}`, color: 'red' });
          }
          // No mostrar output en pantalla cuando hay redirección
        } else {
          output = result;
        }
      }
    }

    return output;
  }

  static async _executeChain(parts, user) {
    const out = [];
    for (const part of parts) {
      const result = await this.execute(part.trim(), user);
      out.push(...result);
    }
    return out;
  }

  /**
   * Ejecuta un comando individual.
   * Retorna array de { text, color }
   */
  static async _runCommand(cmd, args, user, pipeInput = null) {
    const { flags, rest } = CommandParser.getFlags(args);

    // ── MAPA DE COMANDOS ──────────────────────────────
    switch (cmd) {

      // ── NAVEGACIÓN Y ARCHIVOS ──
      case 'pwd':    return this._pwd();
      case 'ls':     return this._ls(rest, flags, user);
      case 'cd':     return this._cd(rest[0], user);
      case 'mkdir':  return this._mkdir(rest, flags, user);
      case 'touch':  return this._touch(rest, user);
      case 'rm':     return this._rm(rest, flags, user);
      case 'rmdir':  return this._rmdir(rest, user);
      case 'cp':     return this._cp(rest, flags, user);
      case 'mv':     return this._mv(rest, user);
      case 'find':   return this._find(rest, flags);
      case 'tree':   return this._tree(rest);

      // ── CONTENIDO DE ARCHIVOS ──
      case 'cat':    return this._cat(rest, user, pipeInput);
      case 'head':   return this._head(rest, flags, user, pipeInput);
      case 'tail':   return this._tail(rest, flags, user, pipeInput);
      case 'wc':     return this._wc(rest, flags, user, pipeInput);
      case 'grep':   return this._grep(rest, flags, user, pipeInput);
      case 'echo':   return this._echo(args, flags);
      case 'more':
      case 'less':   return this._cat(rest, user, pipeInput);  // Simplificado

      // ── PERMISOS ──
      case 'chmod':  return this._chmod(rest, user);
      case 'chown':  return this._chown(rest, user);
      case 'stat':   return this._stat(rest[0], user);

      // ── SISTEMA ──
      case 'ps':     return this._ps(flags);
      case 'top':    return this._top();
      case 'df':     return this._df(flags);
      case 'du':     return this._du(rest, flags);
      case 'free':   return this._free();
      case 'uname':  return this._uname(flags);
      case 'whoami': return this._whoami(user);
      case 'id':     return this._id(user);
      case 'hostname': return [{ text: 'debian', color: '' }];
      case 'uptime': return this._uptime();
      case 'date':   return [{ text: new Date().toString(), color: '' }];
      case 'env':    return this._env();
      case 'export': return this._export(rest);

      // ── APT (paquetes) ──
      case 'apt':
      case 'apt-get': return await this._apt(rest, flags, user);

      // ── AUTENTICACIÓN ──
      case 'su':     return this._su(rest[0]);
      case 'sudo':   return await this._sudo(rest, user);
      case 'passwd': return this._passwd(user);
      case 'exit':
      case 'logout': return this._exit();

      // ── RED ──
      case 'ping':   return this._ping(rest[0]);
      case 'ifconfig':
      case 'ip':     return this._ifconfig(args);
      case 'ssh':    return this._ssh(rest);
      case 'curl':   return this._curl(rest, flags);
      case 'wget':   return this._wget(rest, flags);
      case 'net':    return this._netToggle(rest[0]);  // Comando especial del simulador

      // ── COMPRESIÓN ──
      case 'tar':    return this._tar(args);
      case 'zip':    return this._zip(rest, flags);
      case 'unzip':  return this._unzip(rest, flags);

      // ── TAREAS PROGRAMADAS ──
      case 'at':     return this._at(rest);
      case 'cron':
      case 'crontab': return this._crontab(rest, flags);

      // ── SHELL / MISC ──
      case 'clear':  return [{ text: '\x1b[2J', color: '', clear: true }];
      case 'help':   return this._help();
      case 'man':    return this._man(rest[0]);
      case 'history':return this._history();
      case 'alias':  return this._alias(rest);
      case 'which':  return this._which(rest[0]);
      case 'type':   return this._which(rest[0]);
      case 'sleep':  return await this._sleep(rest[0]);

      // ── EDITORES (simulados) ──
      case 'nano':
      case 'vim':
      case 'vi':     return this._editor(cmd, rest[0]);

      default:
        // Verificar si es un paquete instalado
        if (sysState.installedPackages.has(cmd)) {
          return [{ text: `${cmd}: simulado. Ejecutado exitosamente.`, color: 'green-d' }];
        }
        return [{ text: `bash: ${cmd}: command not found`, color: 'red' }];
    }
  }

  // ══════════════════════════════════════════════════════
  // IMPLEMENTACIÓN DE COMANDOS
  // ══════════════════════════════════════════════════════

  // ── pwd ──
  static _pwd() {
    return [{ text: vfs.currentPath, color: '' }];
  }

  // ── ls ──
  static _ls(paths, flags, user) {
    const targetPath = paths[0] || vfs.currentPath;
    const result = vfs.ls(targetPath, { all: flags.has('a') || flags.has('A') }, user);

    if (!result.ok) return [{ text: result.err, color: 'red' }];

    // Modo largo (-l)
    if (flags.has('l')) {
      const lines = [{ text: `total ${result.entries.length}`, color: 'gray' }];
      for (const entry of result.entries) {
        const type = entry.type === 'dir' ? 'd' : '-';
        const perms = entry.permissions || 'rw-r--r--';
        const size = entry.type === 'file' ? String(entry.size || 0).padStart(6) : '     0';
        const mtime = entry.mtime ? new Date(entry.mtime).toLocaleDateString('es-UY', { month: 'short', day: '2-digit' }) : 'Jan  1';
        const name = entry.type === 'dir'
          ? entry.name + '/'
          : entry.name;
        const color = entry.type === 'dir' ? 'blue' : entry.permissions?.includes('x') ? 'green' : '';
        lines.push({
          text: `${type}${perms} 1 ${(entry.owner||'root').padEnd(8)} ${(entry.group||'root').padEnd(8)} ${size} ${mtime} ${name}`,
          color
        });
      }
      return lines;
    }

    // Modo normal: en columnas
    if (result.entries.length === 0) return [];

    const names = result.entries.map(e => ({
      text: e.type === 'dir' ? e.name + '/' : e.name,
      color: e.type === 'dir' ? 'blue' : e.permissions?.includes('x') ? 'green' : ''
    }));

    // Agrupar en filas de 4
    const cols = 4;
    const maxLen = Math.max(...names.map(n => n.text.length)) + 2;
    const rows = [];
    for (let i = 0; i < names.length; i += cols) {
      const row = names.slice(i, i + cols);
      rows.push({ text: row.map(n => n.text.padEnd(maxLen)).join(''), color: '' });
    }
    return rows;
  }

  // ── cd ──
  static _cd(path, user) {
    const result = vfs.cd(path, user);
    if (!result.ok) return [{ text: result.err, color: 'red' }];
    // cd no produce output (como en bash real)
    return [];
  }

  // ── mkdir ──
  static _mkdir(paths, flags, user) {
    if (paths.length === 0) return [{ text: 'mkdir: missing operand', color: 'red' }];
    const out = [];
    for (const p of paths) {
      if (flags.has('p')) {
        // Crear todos los directorios intermedios
        const abs = vfs.resolvePath(p);
        const parts = abs.split('/').filter(Boolean);
        let current = '';
        for (const part of parts) {
          current += '/' + part;
          const node = vfs.getNode(current);
          if (!node) {
            const r = vfs.mkdir(current, {}, user);
            if (!r.ok) { out.push({ text: r.err, color: 'red' }); break; }
          }
        }
      } else {
        const r = vfs.mkdir(p, {}, user);
        if (!r.ok) out.push({ text: r.err, color: 'red' });
      }
    }
    return out;
  }

  // ── touch ──
  static _touch(paths, user) {
    if (paths.length === 0) return [{ text: 'touch: missing file operand', color: 'red' }];
    const out = [];
    for (const p of paths) {
      const r = vfs.touch(p, user);
      if (!r.ok) out.push({ text: r.err, color: 'red' });
    }
    return out;
  }

  // ── rm ──
  static _rm(paths, flags, user) {
    if (paths.length === 0) return [{ text: 'rm: missing operand', color: 'red' }];
    const out = [];
    for (const p of paths) {
      const r = vfs.rm(p, { recursive: flags.has('r') || flags.has('R') || flags.has('rf') }, user);
      if (!r.ok) out.push({ text: r.err, color: 'red' });
      else if (flags.has('v')) out.push({ text: `removed '${p}'`, color: 'green-d' });
    }
    return out;
  }

  // ── rmdir ──
  static _rmdir(paths, user) {
    if (paths.length === 0) return [{ text: 'rmdir: missing operand', color: 'red' }];
    const out = [];
    for (const p of paths) {
      const node = vfs.getNode(p);
      if (!node) { out.push({ text: `rmdir: failed to remove '${p}': No such file or directory`, color: 'red' }); continue; }
      if (node.type !== 'dir') { out.push({ text: `rmdir: failed to remove '${p}': Not a directory`, color: 'red' }); continue; }
      if (Object.keys(node.children).length > 0) { out.push({ text: `rmdir: failed to remove '${p}': Directory not empty`, color: 'red' }); continue; }
      const r = vfs.rm(p, {}, user);
      if (!r.ok) out.push({ text: r.err, color: 'red' });
    }
    return out;
  }

  // ── cp ──
  static _cp(rest, flags, user) {
    if (rest.length < 2) return [{ text: 'cp: missing operand', color: 'red' }];
    const dest = rest[rest.length - 1];
    const sources = rest.slice(0, -1);
    const out = [];
    for (const src of sources) {
      const r = vfs.cp(src, dest, { recursive: flags.has('r') || flags.has('R') }, user);
      if (!r.ok) out.push({ text: r.err, color: 'red' });
      else if (flags.has('v')) out.push({ text: `'${src}' -> '${dest}'`, color: 'green-d' });
    }
    return out;
  }

  // ── mv ──
  static _mv(rest, user) {
    if (rest.length < 2) return [{ text: 'mv: missing operand', color: 'red' }];
    const dest = rest[rest.length - 1];
    const sources = rest.slice(0, -1);
    const out = [];
    for (const src of sources) {
      const r = vfs.mv(src, dest, user);
      if (!r.ok) out.push({ text: r.err, color: 'red' });
    }
    return out;
  }

  // ── find ──
  static _find(rest, flags) {
    const startPath = rest[0] || '.';
    const nameIdx = rest.indexOf('-name');
    const opts = nameIdx >= 0 ? { name: rest[nameIdx + 1] } : {};
    const result = vfs.find(startPath, opts);
    if (!result.ok) return [{ text: result.err, color: 'red' }];
    return result.results.map(r => ({ text: r, color: '' }));
  }

  // ── tree ──
  static _tree(rest) {
    if (!sysState.installedPackages.has('tree')) {
      return [{ text: 'bash: tree: command not found\nInstalar con: apt install tree', color: 'red' }];
    }
    const path = rest[0] || vfs.currentPath;
    const node = vfs.getNode(path);
    if (!node) return [{ text: `tree: '${path}': No such file or directory`, color: 'red' }];
    const lines = [];
    const draw = (n, prefix = '', isLast = true) => {
      const connector = isLast ? '└── ' : '├── ';
      const ext = prefix ? connector : '';
      const color = n.type === 'dir' ? 'blue' : '';
      lines.push({ text: prefix + ext + (n.type === 'dir' ? n.name + '/' : n.name), color });
      if (n.type === 'dir') {
        const children = Object.values(n.children);
        children.forEach((child, i) => {
          draw(child, prefix + (isLast ? '    ' : '│   '), i === children.length - 1);
        });
      }
    };
    lines.push({ text: path, color: 'blue' });
    const children = Object.values(node.children || {});
    children.forEach((child, i) => draw(child, '', i === children.length - 1));
    return lines;
  }

  // ── cat ──
  static _cat(paths, user, pipeInput) {
    if (pipeInput !== null) return pipeInput.split('\n').map(t => ({ text: t, color: '' }));
    if (paths.length === 0) return [{ text: 'cat: missing operand', color: 'red' }];
    const out = [];
    for (const p of paths) {
      const r = vfs.readFile(vfs.resolvePath(p), user);
      if (!r.ok) { out.push({ text: `cat: ${r.err}`, color: 'red' }); continue; }
      const lines = r.content.split('\n');
      lines.forEach(line => out.push({ text: line, color: '' }));
    }
    return out;
  }

  // ── head ──
  static _head(paths, flags, user, pipeInput) {
    const n = parseInt(flags.has('n') ? [...flags].find(f => !isNaN(parseInt(f))) || '10' : '10') || 10;
    let lines;
    if (pipeInput !== null) {
      lines = pipeInput.split('\n');
    } else {
      if (paths.length === 0) return [{ text: 'head: missing operand', color: 'red' }];
      const r = vfs.readFile(vfs.resolvePath(paths[0]), user);
      if (!r.ok) return [{ text: `head: ${r.err}`, color: 'red' }];
      lines = r.content.split('\n');
    }
    return lines.slice(0, n).map(t => ({ text: t, color: '' }));
  }

  // ── tail ──
  static _tail(paths, flags, user, pipeInput) {
    const n = parseInt(flags.has('n') ? [...flags].find(f => !isNaN(parseInt(f))) || '10' : '10') || 10;
    let lines;
    if (pipeInput !== null) {
      lines = pipeInput.split('\n');
    } else {
      if (paths.length === 0) return [{ text: 'tail: missing operand', color: 'red' }];
      const r = vfs.readFile(vfs.resolvePath(paths[0]), user);
      if (!r.ok) return [{ text: `tail: ${r.err}`, color: 'red' }];
      lines = r.content.split('\n');
    }
    return lines.slice(-n).map(t => ({ text: t, color: '' }));
  }

  // ── wc ──
  static _wc(paths, flags, user, pipeInput) {
    let content;
    let filename = '';
    if (pipeInput !== null) {
      content = pipeInput;
    } else {
      if (paths.length === 0) return [{ text: 'wc: missing operand', color: 'red' }];
      const r = vfs.readFile(vfs.resolvePath(paths[0]), user);
      if (!r.ok) return [{ text: `wc: ${r.err}`, color: 'red' }];
      content = r.content;
      filename = paths[0];
    }
    const lines = content.split('\n').length - 1;
    const words = content.split(/\s+/).filter(Boolean).length;
    const bytes = content.length;

    if (flags.has('l')) return [{ text: `${String(lines).padStart(7)} ${filename}`, color: '' }];
    if (flags.has('w')) return [{ text: `${String(words).padStart(7)} ${filename}`, color: '' }];
    if (flags.has('c')) return [{ text: `${String(bytes).padStart(7)} ${filename}`, color: '' }];
    return [{ text: `${String(lines).padStart(7)} ${String(words).padStart(7)} ${String(bytes).padStart(7)} ${filename}`, color: '' }];
  }

  // ── grep ──
  static _grep(args, flags, user, pipeInput) {
    let pattern, paths;
    if (pipeInput !== null) {
      pattern = args[0];
      paths = [];
    } else {
      if (args.length < 2) return [{ text: 'Usage: grep PATTERN FILE', color: 'red' }];
      pattern = args[0];
      paths = args.slice(1);
    }

    if (!pattern) return [{ text: 'grep: missing pattern', color: 'red' }];

    const caseInsensitive = flags.has('i');
    const regex = new RegExp(pattern, caseInsensitive ? 'gi' : 'g');
    const showLineNum = flags.has('n');
    const invertMatch = flags.has('v');
    const out = [];

    const processContent = (content, fname) => {
      content.split('\n').forEach((line, i) => {
        const matches = invertMatch ? !regex.test(line) : regex.test(line);
        regex.lastIndex = 0; // Reset para global regex
        if (matches) {
          const prefix = paths.length > 1 ? `${fname}:` : '';
          const lineNumStr = showLineNum ? `${i+1}:` : '';
          // Resaltar match en la línea
          const highlighted = line.replace(regex, m => `\x01${m}\x00`);
          out.push({ text: prefix + lineNumStr + highlighted, color: 'green-d', highlight: pattern });
        }
      });
    };

    if (pipeInput !== null) {
      processContent(pipeInput, '');
    } else {
      for (const p of paths) {
        const r = vfs.readFile(vfs.resolvePath(p), user);
        if (!r.ok) { out.push({ text: `grep: ${r.err}`, color: 'red' }); continue; }
        processContent(r.content, p);
      }
    }
    return out;
  }

  // ── echo ──
  static _echo(args, flags) {
    // Reconstruir el texto sin flags
    const text = args.filter(a => !a.startsWith('-')).join(' ');
    // Expandir variables de entorno básicas ($USER, $HOME, etc.)
    const expanded = text.replace(/\$(\w+)/g, (_, varName) => {
      return sysState.envVars[varName] || auth.currentUser || '';
    });
    // Sin salto de línea si -n
    return [{ text: flags.has('n') ? expanded : expanded, color: '' }];
  }

  // ── chmod ──
  static _chmod(args, user) {
    if (args.length < 2) return [{ text: 'chmod: missing operand', color: 'red' }];
    const mode = args[0];
    const paths = args.slice(1);
    const out = [];
    for (const p of paths) {
      const r = vfs.chmod(mode, vfs.resolvePath(p), user);
      if (!r.ok) out.push({ text: r.err, color: 'red' });
    }
    return out;
  }

  // ── chown ──
  static _chown(args, user) {
    if (args.length < 2) return [{ text: 'chown: missing operand', color: 'red' }];
    const ownerSpec = args[0];
    const paths = args.slice(1);
    const out = [];
    for (const p of paths) {
      const r = vfs.chown(ownerSpec, vfs.resolvePath(p), user);
      if (!r.ok) out.push({ text: r.err, color: 'red' });
    }
    return out;
  }

  // ── stat ──
  static _stat(path, user) {
    if (!path) return [{ text: 'stat: missing operand', color: 'red' }];
    const node = vfs.getNode(path);
    if (!node) return [{ text: `stat: cannot statx '${path}': No such file or directory`, color: 'red' }];
    const abs = vfs.resolvePath(path);
    return [
      { text: `  File: ${abs}`, color: '' },
      { text: `  Size: ${node.size || 0}\t\tBlocks: ${Math.ceil((node.size || 1) / 512)}\t IO Block: 4096  ${node.type}`, color: '' },
      { text: `Device: sda1\tInode: ${Math.floor(Math.random()*999999)}\t\tLinks: 1`, color: '' },
      { text: `Access: (0${this._rwxToOctal(node.permissions)}/${node.type === 'dir' ? 'd' : '-'}${node.permissions})  Uid: (${node.owner === 'root' ? '0' : '1000'}/${node.owner})   Gid: (${node.group === 'root' ? '0' : '1000'}/${node.group})`, color: '' },
      { text: `Modify: ${node.mtime ? new Date(node.mtime).toISOString().replace('T',' ').slice(0,19) : '-'} +0000`, color: '' }
    ];
  }

  static _rwxToOctal(perms) {
    if (!perms || perms.length < 9) return '644';
    const map = { '---': 0, '--x': 1, '-w-': 2, '-wx': 3, 'r--': 4, 'r-x': 5, 'rw-': 6, 'rwx': 7 };
    return '' + (map[perms.slice(0,3)] || 6) + (map[perms.slice(3,6)] || 4) + (map[perms.slice(6,9)] || 4);
  }

  // ── ps ──
  static _ps(flags) {
    const out = [{ text: '  PID TTY          TIME CMD', color: 'gray' }];
    let procs = sysState.processes;
    if (flags.has('a') || flags.has('x') || flags.has('u')) {
      // ps aux
      out[0] = { text: 'USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND', color: 'gray' };
      procs.forEach(p => {
        out.push({
          text: `${p.user.padEnd(12)} ${String(p.pid).padStart(5)} ${p.cpu.toFixed(1).padStart(4)} ${p.mem.toFixed(1).padStart(4)} ${String(Math.floor(Math.random()*50000)).padStart(7)} ${String(Math.floor(Math.random()*10000)).padStart(6)} ?        Ss   00:00   0:0${p.pid % 9} ${p.cmd}`,
          color: p.user === 'root' ? 'gray' : ''
        });
      });
    } else {
      procs.filter(p => p.user === auth.currentUser).forEach(p => {
        out.push({ text: `${String(p.pid).padStart(5)} pts/0    00:00:0${p.pid % 9} ${p.cmd.split('/').pop()}`, color: '' });
      });
    }
    return out;
  }

  // ── top (simulado dinámico) ──
  static _top() {
    const memUsed = Math.floor(200 + Math.random() * 100);
    const memTotal = 2048;
    const cpuPct = (Math.random() * 10).toFixed(1);
    const out = [
      { text: `top - ${new Date().toLocaleTimeString()}  up 2:34,  1 user,  load average: 0.${Math.floor(Math.random()*9)}2, 0.${Math.floor(Math.random()*9)}5, 0.${Math.floor(Math.random()*9)}8`, color: 'bold' },
      { text: `Tasks: ${sysState.processes.length} total,   1 running,  ${sysState.processes.length - 1} sleeping,   0 stopped`, color: '' },
      { text: `%Cpu(s):  ${cpuPct} us,  0.3 sy,  0.0 ni, ${(100 - parseFloat(cpuPct) - 0.3).toFixed(1)} id,  0.0 wa`, color: 'cyan' },
      { text: `MiB Mem :  ${memTotal}.0 total,  ${memTotal - memUsed}.${Math.floor(Math.random()*9)} free,   ${memUsed}.3 used,  400.7 buff/cache`, color: '' },
      { text: `MiB Swap:  1024.0 total,   900.0 free,   124.0 used.  1200.0 avail Mem`, color: '' },
      { text: '', color: '' },
      { text: '  PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND', color: 'gray' }
    ];
    sysState.processes.slice(0, 8).forEach(p => {
      const cpu = (Math.random() * 2).toFixed(1);
      const mem = (Math.random() * 3).toFixed(1);
      out.push({ text: `${String(p.pid).padStart(5)} ${p.user.padEnd(9)} 20   0 ${String(Math.floor(Math.random()*50000)).padStart(7)} ${String(Math.floor(Math.random()*10000)).padStart(6)} ${String(Math.floor(Math.random()*3000)).padStart(6)} S ${cpu.padStart(5)} ${mem.padStart(5)} 0:0${p.pid % 9}.${Math.floor(Math.random()*9)}0 ${p.cmd.split('/').pop().slice(0,15)}`, color: parseFloat(cpu) > 1 ? 'yellow' : '' });
    });
    out.push({ text: '', color: '' });
    out.push({ text: '(Simulado — top real requeriría actualización continua)', color: 'gray' });
    return out;
  }

  // ── df ──
  static _df(flags) {
    const result = vfs.df();
    const out = flags.has('h')
      ? [{ text: 'Filesystem      Size  Used Avail Use% Mounted on', color: 'gray' }]
      : [{ text: 'Filesystem     1K-blocks    Used Available Use% Mounted on', color: 'gray' }];
    result.data.forEach(row => {
      out.push({ text: `${row.filesystem.padEnd(15)} ${row.size.padStart(6)}  ${row.used.padStart(5)} ${row.avail.padStart(5)}  ${row.pct} ${row.mount}`, color: '' });
    });
    return out;
  }

  // ── du ──
  static _du(paths, flags) {
    const path = paths[0] || vfs.currentPath;
    const node = vfs.getNode(path);
    if (!node) return [{ text: `du: cannot access '${path}': No such file or directory`, color: 'red' }];
    const size = flags.has('h') ? '4.0K' : '4';
    return [{ text: `${size}\t${path}`, color: '' }];
  }

  // ── free ──
  static _free() {
    return [
      { text: '               total        used        free      shared  buff/cache   available', color: 'gray' },
      { text: 'Mem:         2097152      512340      876543       12345      708269     1400000', color: '' },
      { text: 'Swap:        1048576       12345     1036231', color: '' }
    ];
  }

  // ── uname ──
  static _uname(flags) {
    if (flags.has('a')) {
      return [{ text: 'Linux debian 6.1.0-debian #1 SMP Debian 6.1.0 x86_64 GNU/Linux', color: '' }];
    }
    return [{ text: 'Linux', color: '' }];
  }

  // ── whoami ──
  static _whoami(user) {
    return [{ text: user, color: '' }];
  }

  // ── id ──
  static _id(user) {
    if (user === 'root') return [{ text: 'uid=0(root) gid=0(root) groups=0(root)', color: '' }];
    return [{ text: `uid=1000(${user}) gid=1000(${user}) groups=1000(${user}),27(sudo)`, color: '' }];
  }

  // ── uptime ──
  static _uptime() {
    const h = Math.floor(Math.random() * 5) + 1;
    const m = Math.floor(Math.random() * 59);
    return [{ text: ` ${new Date().toLocaleTimeString()} up ${h}:${String(m).padStart(2,'0')},  1 user,  load average: 0.08, 0.12, 0.09`, color: '' }];
  }

  // ── env / export ──
  static _env() {
    return Object.entries(sysState.envVars).map(([k, v]) => ({ text: `${k}=${v}`, color: '' }));
  }

  static _export(args) {
    if (args.length === 0) return this._env();
    for (const arg of args) {
      const [k, v] = arg.split('=');
      if (k && v !== undefined) sysState.envVars[k] = v;
    }
    return [];
  }

  // ── APT ──
  static async _apt(args, flags, user) {
    const subCmd = args[0];
    const pkg = args[1];
    const out = [];

    if (!sysState.internet && subCmd !== 'list') {
      return [{ text: 'E: Could not connect to internet. Check connection (net off/on)', color: 'red' }];
    }

    switch (subCmd) {
      case 'update':
        out.push({ text: 'Hit:1 http://deb.debian.org/debian bookworm InRelease', color: 'green-d' });
        out.push({ text: 'Hit:2 http://security.debian.org/debian-security bookworm-security InRelease', color: 'green-d' });
        out.push({ text: 'Reading package lists... Done', color: '' });
        out.push({ text: `Building dependency tree... Done\nReading state information... Done\n${Math.floor(Math.random()*20)} packages can be upgraded.`, color: '' });
        sysState.aptListUpdated = true;
        return out;

      case 'upgrade':
        if (!sysState.aptListUpdated) {
          return [{ text: 'E: Run apt update first', color: 'yellow' }];
        }
        out.push({ text: 'Reading package lists... Done', color: '' });
        out.push({ text: 'Calculating upgrade... Done', color: '' });
        out.push({ text: '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.', color: '' });
        return out;

      case 'install':
        if (!pkg) return [{ text: 'E: No package specified', color: 'red' }];
        if (user !== 'root') return [{ text: 'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock, are you root?', color: 'red' }];
        if (sysState.installedPackages.has(pkg)) {
          return [{ text: `${pkg} is already the newest version.`, color: 'green-d' }];
        }
        if (!sysState.availablePackages[pkg]) {
          return [{ text: `E: Unable to locate package ${pkg}`, color: 'red' }];
        }
        // Simular instalación con progreso
        out.push({ text: `Reading package lists... Done`, color: '' });
        out.push({ text: `Building dependency tree... Done`, color: '' });
        out.push({ text: `The following NEW packages will be installed:\n  ${pkg}`, color: '' });
        out.push({ text: `0 upgraded, 1 newly installed, 0 to remove.`, color: '' });
        out.push({ text: `Need to get ${sysState.availablePackages[pkg].size} of archives.`, color: '' });
        out.push({ text: `Get:1 http://deb.debian.org/debian bookworm/${pkg} ${sysState.availablePackages[pkg].version}`, color: 'green-d' });
        out.push({ text: `Fetched ${sysState.availablePackages[pkg].size} in 1s (${sysState.availablePackages[pkg].size}/s)`, color: '' });
        out.push({ text: `Selecting previously unselected package ${pkg}.`, color: '' });
        out.push({ text: `(Reading database ... 45678 files and directories currently installed.)`, color: 'gray' });
        out.push({ text: `Unpacking ${pkg} (${sysState.availablePackages[pkg].version}) ...`, color: '' });
        out.push({ text: `Setting up ${pkg} (${sysState.availablePackages[pkg].version}) ...`, color: '' });
        out.push({ text: `Processing triggers for man-db (2.11.2) ...`, color: '' });
        sysState.installedPackages.add(pkg);
        return out;

      case 'remove':
      case 'purge':
        if (!pkg) return [{ text: 'E: No package specified', color: 'red' }];
        if (user !== 'root') return [{ text: 'E: Permission denied - run as root', color: 'red' }];
        if (!sysState.installedPackages.has(pkg)) {
          return [{ text: `Package '${pkg}' is not installed, so not removed`, color: 'yellow' }];
        }
        sysState.installedPackages.delete(pkg);
        out.push({ text: `Removing ${pkg} ...`, color: '' });
        out.push({ text: `Package ${pkg} removed successfully.`, color: 'green-d' });
        return out;

      case 'list':
        if (flags.has('installed')) {
          out.push({ text: 'Listing... Done', color: 'gray' });
          for (const pkg of sysState.installedPackages) {
            out.push({ text: `${pkg}/bookworm,now installed`, color: '' });
          }
        } else {
          out.push({ text: 'Listing... Done', color: 'gray' });
          for (const [name, info] of Object.entries(sysState.availablePackages)) {
            out.push({ text: `${name}/bookworm ${info.version} amd64 - ${info.desc}`, color: '' });
          }
        }
        return out;

      case 'search':
        if (!pkg) return [{ text: 'apt search <package>', color: 'red' }];
        const results = Object.entries(sysState.availablePackages)
          .filter(([n, i]) => n.includes(pkg) || i.desc.includes(pkg));
        if (!results.length) return [{ text: `No results for '${pkg}'`, color: 'yellow' }];
        return results.map(([n, i]) => ({ text: `${n} - ${i.desc}`, color: '' }));

      default:
        return [{ text: `apt: unknown command: ${subCmd}\nUsage: apt {update|install|remove|list|search} [pkg]`, color: 'red' }];
    }
  }

  // ── su ──
  static _su(targetUser = 'root') {
    const result = auth.initSu(targetUser);
    if (result.ok) {
      return [{ text: ``, color: '', switchUser: result.newUser }];
    }
    if (result.needPassword) {
      return [{ text: '', color: '', needPassword: true, passwordPrompt: result.prompt, suTarget: targetUser }];
    }
    return [{ text: result.error, color: 'red' }];
  }

  // ── sudo ──
  static async _sudo(args, user) {
    if (args.length === 0) return [{ text: 'usage: sudo command', color: 'red' }];
    const command = args.join(' ');
    const result = auth.initSudo(command);

    if (result.ok && result.noPassword) {
      // Ejecutar como root directamente
      const prevUser = auth.session.currentUser;
      auth.session.currentUser = 'root';
      const output = await CommandExecutor.execute(command, 'root');
      auth.session.currentUser = prevUser;
      return output;
    }
    if (result.ok) {
      const prevUser = auth.session.currentUser;
      auth.session.currentUser = 'root';
      const output = await CommandExecutor.execute(command, 'root');
      auth.session.currentUser = prevUser;
      return output;
    }
    if (result.needPassword) {
      return [{ text: '', color: '', needPassword: true, passwordPrompt: result.prompt, sudoCommand: command }];
    }
    return [{ text: result.error, color: 'red' }];
  }

  // ── passwd ──
  static _passwd(user) {
    return [{ text: `passwd: Use 'su root' para cambiar contraseñas en el simulador.`, color: 'yellow' }];
  }

  // ── exit ──
  static _exit() {
    const result = auth.exitUser();
    if (result.logout) {
      return [{ text: '', color: '', logout: true }];
    }
    return [{ text: `logout`, color: 'gray', switchUser: result.newUser }];
  }

  // ── ping ──
  static _ping(host) {
    if (!host) return [{ text: 'Usage: ping host', color: 'red' }];
    if (!sysState.internet) return [{ text: `ping: connect: Network is unreachable`, color: 'red' }];
    return [
      { text: `PING ${host} (93.184.216.34) 56(84) bytes of data.`, color: '' },
      { text: `64 bytes from ${host} (93.184.216.34): icmp_seq=1 ttl=52 time=12.3 ms`, color: 'green-d' },
      { text: `64 bytes from ${host} (93.184.216.34): icmp_seq=2 ttl=52 time=11.8 ms`, color: 'green-d' },
      { text: `64 bytes from ${host} (93.184.216.34): icmp_seq=3 ttl=52 time=13.1 ms`, color: 'green-d' },
      { text: `--- ${host} ping statistics ---`, color: '' },
      { text: `3 packets transmitted, 3 received, 0% packet loss, time 2003ms`, color: 'green' },
      { text: `rtt min/avg/max/mdev = 11.8/12.4/13.1/0.541 ms`, color: '' }
    ];
  }

  // ── ifconfig / ip ──
  static _ifconfig(args) {
    const status = sysState.internet ? 'UP' : 'DOWN';
    return [
      { text: `eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500`, color: sysState.internet ? '' : 'red' },
      { text: `        inet 192.168.1.100  netmask 255.255.255.0  broadcast 192.168.1.255`, color: '' },
      { text: `        inet6 fe80::a00:27ff:fecd:5432  prefixlen 64  scopeid 0x20<link>`, color: 'gray' },
      { text: `        ether 08:00:27:cd:54:32  txqueuelen 1000  (Ethernet)`, color: 'gray' },
      { text: `        RX packets 12543  bytes 15230456 (14.5 MiB)`, color: '' },
      { text: `        TX packets 8234   bytes 1234567 (1.1 MiB)`, color: '' },
      { text: '', color: '' },
      { text: `lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536`, color: '' },
      { text: `        inet 127.0.0.1  netmask 255.0.0.0`, color: '' },
      { text: `        State: ${status}`, color: status === 'UP' ? 'green' : 'red' }
    ];
  }

  // ── ssh ──
  static _ssh(args) {
    if (!sysState.internet) return [{ text: 'ssh: connect: Network is unreachable', color: 'red' }];
    const target = args[0] || 'host';
    return [
      { text: `The authenticity of host '${target}' can't be established.`, color: 'yellow' },
      { text: `SSH connection simulation — no real connection established.`, color: 'gray' },
      { text: `(En un sistema real, ssh establecería una conexión segura cifrada con clave pública/privada)`, color: 'gray' }
    ];
  }

  // ── curl ──
  static _curl(args, flags) {
    if (!sysState.internet) return [{ text: 'curl: (6) Could not resolve host: Network unreachable', color: 'red' }];
    const url = args.find(a => a.startsWith('http')) || args[0];
    if (!url) return [{ text: 'curl: no URL specified', color: 'red' }];
    return [{ text: `  % Total    % Received % Xferd  Average Speed   Time`, color: 'gray' },
            { text: `100   256  100   256    0     0   2048      0  0:00:01 --:--:-- 0:00:01  2048`, color: '' },
            { text: `[Contenido simulado de ${url}]`, color: 'green-d' }];
  }

  // ── wget ──
  static _wget(args, flags) {
    if (!sysState.internet) return [{ text: 'wget: unable to resolve host address — network unreachable', color: 'red' }];
    const url = args[0];
    if (!url) return [{ text: 'Usage: wget URL', color: 'red' }];
    const filename = url.split('/').pop() || 'index.html';
    vfs.touch(filename, auth.currentUser);
    const node = vfs.getNode(filename);
    if (node) node.content = `[Contenido descargado de ${url}]\n`;
    return [
      { text: `--${new Date().toISOString()}--  ${url}`, color: 'green-d' },
      { text: `Resolving ${url.split('/')[2]}... 93.184.216.34`, color: '' },
      { text: `Connecting to ${url.split('/')[2]}... connected.`, color: '' },
      { text: `HTTP request sent, awaiting response... 200 OK`, color: 'green' },
      { text: `Length: 1024 (1.0K)`, color: '' },
      { text: `Saving to: '${filename}'`, color: '' },
      { text: `${filename}   100%[===================>]   1.00K  --.-KB/s    in 0s`, color: 'green' },
      { text: `'${filename}' saved [1024/1024]`, color: 'green' }
    ];
  }

  // ── net toggle (comando especial del simulador) ──
  static _netToggle(action) {
    if (action === 'off') {
      sysState.internet = false;
      return [{ text: '🔴 Red desconectada. Los comandos que requieren internet fallarán.', color: 'yellow' }];
    }
    if (action === 'on') {
      sysState.internet = true;
      return [{ text: '🟢 Red conectada.', color: 'green' }];
    }
    return [{ text: `Estado de red: ${sysState.internet ? '🟢 Conectada' : '🔴 Desconectada'}`, color: sysState.internet ? 'green' : 'red' },
            { text: 'Usar: net on | net off', color: 'gray' }];
  }

  // ── tar ──
  static _tar(args) {
    const flags = args.filter(a => a.startsWith('-') || /^[a-z]+$/.test(a));
    const flagStr = flags.join('');
    const files = args.filter(a => !a.startsWith('-'));

    if (flagStr.includes('c') && flagStr.includes('z') && flagStr.includes('f')) {
      if (files.length < 2) return [{ text: 'tar: need archive name and source', color: 'red' }];
      const archive = files[0];
      const source = files[1];
      const result = vfs.tarCreate(vfs.resolvePath(archive), source);
      if (!result.ok) return [{ text: result.err, color: 'red' }];
      return [{ text: `${source}`, color: 'green-d' }];
    }

    if (flagStr.includes('x') && flagStr.includes('f')) {
      const archive = files[0];
      if (!archive) return [{ text: 'tar: need archive name', color: 'red' }];
      const result = vfs.tarExtract(vfs.resolvePath(archive));
      if (!result.ok) return [{ text: result.err, color: 'red' }];
      return [{ text: result.msg || 'Extracted.', color: 'green-d' }];
    }

    if (flagStr.includes('t')) {
      return [{ text: 'drwxr-xr-x alumno/alumno    0 2024-01-01 archive/', color: '' },
              { text: '-rw-r--r-- alumno/alumno  256 2024-01-01 archive/file.txt', color: '' }];
    }

    return [{ text: 'tar: usage: tar [-czf|-xzf|-tzf] archive.tar.gz [files]', color: 'red' }];
  }

  // ── zip ──
  static _zip(args, flags) {
    if (args.length < 2) return [{ text: 'Usage: zip archive.zip file1 [file2 ...]', color: 'red' }];
    const archive = args[0];
    const files = args.slice(1);
    const result = vfs.zipCreate(archive.endsWith('.zip') ? archive : archive + '.zip', files);
    if (!result.ok) return [{ text: result.err, color: 'red' }];
    return files.map(f => ({ text: `  adding: ${f} (deflated 64%)`, color: 'green-d' }));
  }

  // ── unzip ──
  static _unzip(args, flags) {
    if (args.length === 0) return [{ text: 'Usage: unzip archive.zip', color: 'red' }];
    const archive = args[0];
    const result = vfs.zipExtract(vfs.resolvePath(archive));
    if (!result.ok) return [{ text: result.err, color: 'red' }];
    return [{ text: `Archive:  ${archive}`, color: '' },
            { text: `  inflating: README.txt`, color: 'green-d' },
            { text: `Extraction complete.`, color: 'green' }];
  }

  // ── at ──
  static _at(args) {
    const timeStr = args.join(' ') || 'now + 1 minute';
    const taskId = sysState.atTasks.length + 1;
    sysState.atTasks.push({ id: taskId, time: timeStr, created: new Date() });
    setTimeout(() => {
      // Simular la ejecución de la tarea
      console.log(`[at] Task ${taskId} executed`);
    }, 5000);
    return [
      { text: `warning: commands will be executed using /bin/sh`, color: 'yellow' },
      { text: `job ${taskId} at ${new Date().toLocaleString()}`, color: '' },
      { text: `(job ${taskId} scheduled)`, color: 'green-d' }
    ];
  }

  // ── crontab ──
  static _crontab(args, flags) {
    if (flags.has('l')) {
      if (sysState.cronJobs.length === 0) {
        return [{ text: 'no crontab for ' + auth.currentUser, color: 'gray' }];
      }
      return sysState.cronJobs.map(j => ({ text: j, color: '' }));
    }
    if (flags.has('e')) {
      const newJob = '*/5 * * * * /usr/bin/echo "cron job ejecutado"';
      sysState.cronJobs.push(newJob);
      return [{ text: `crontab: installing new crontab`, color: 'green-d' },
              { text: newJob, color: 'gray' }];
    }
    if (flags.has('r')) {
      sysState.cronJobs = [];
      return [{ text: 'crontab: crontab removed', color: 'yellow' }];
    }
    return [{ text: 'Usage: crontab [-l|-e|-r]', color: '' }];
  }

  // ── editor (vim/nano simulado) ──
  static _editor(name, file) {
    return [
      { text: `${name}: Editor de texto simulado.`, color: 'yellow' },
      { text: `Para crear/editar archivos, usá redirecciones:`, color: 'gray' },
      { text: `  echo "contenido" > ${file || 'archivo.txt'}`, color: 'cyan' },
      { text: `  echo "más líneas" >> ${file || 'archivo.txt'}`, color: 'cyan' },
      { text: `  cat ${file || 'archivo.txt'}`, color: 'cyan' }
    ];
  }

  // ── which ──
  static _which(cmd) {
    if (!cmd) return [{ text: 'which: missing argument', color: 'red' }];
    const paths = {
      bash: '/bin/bash', ls: '/bin/ls', cd: '/bin/cd', pwd: '/bin/pwd',
      cat: '/bin/cat', grep: '/bin/grep', find: '/usr/bin/find', tar: '/bin/tar',
      zip: '/usr/bin/zip', unzip: '/usr/bin/unzip', apt: '/usr/bin/apt',
      vim: '/usr/bin/vim', nano: '/bin/nano', htop: '/usr/bin/htop'
    };
    if (sysState.installedPackages.has(cmd) || paths[cmd]) {
      return [{ text: paths[cmd] || `/usr/bin/${cmd}`, color: '' }];
    }
    return [{ text: `${cmd} not found`, color: 'red' }];
  }

  // ── sleep ──
  static async _sleep(secs) {
    const s = parseInt(secs) || 1;
    await new Promise(r => setTimeout(r, Math.min(s * 1000, 5000)));
    return [];
  }

  // ── man ──
  static _man(cmd) {
    if (!cmd) return [{ text: 'What manual page do you want?', color: '' }];
    const manPages = {
      ls:    'LS(1)\n\nNAME\n  ls - list directory contents\n\nSINOPSIS\n  ls [OPTION]... [FILE]...\n\nOPCIONES PRINCIPALES\n  -l  formato largo detallado\n  -a  mostrar archivos ocultos\n  -h  tamaños legibles por humanos\n  -R  recursivo',
      cd:    'CD(1)\n\nNAME\n  cd - change directory\n\nSINOPSIS\n  cd [DIRECTORIO]\n\nEJEMPLOS\n  cd /home    ir a /home\n  cd ..       subir un nivel\n  cd ~        ir al home\n  cd -        volver al directorio anterior',
      chmod: 'CHMOD(1)\n\nNAME\n  chmod - change file mode bits\n\nSINOPSIS\n  chmod [OPTION]... MODE FILE...\n\nEJEMPLOS\n  chmod 755 script.sh   rwxr-xr-x\n  chmod 644 archivo     rw-r--r--\n  chmod +x script.sh    agregar ejecución',
      tar:   'TAR(1)\n\nNAME\n  tar - tape archive utility\n\nSINOPSIS\n  tar [OPTION] ARCHIVO FUENTE\n\nEJEMPLOS\n  tar -czf backup.tgz directorio/  comprimir\n  tar -xzf backup.tgz               extraer\n  tar -tzf backup.tgz               listar',
      grep:  'GREP(1)\n\nNAME\n  grep - search text patterns\n\nSINOPSIS\n  grep [OPTIONS] PATTERN [FILE...]\n\nOPCIONES\n  -i  ignorar mayúsculas\n  -n  mostrar número de línea\n  -v  invertir coincidencia\n  -r  recursivo'
    };
    const page = manPages[cmd];
    if (!page) return [{ text: `No manual entry for ${cmd}`, color: 'red' }];
    return page.split('\n').map((line, i) => ({
      text: line,
      color: i === 0 ? 'bold' : line.startsWith('  ') ? '' : line.toUpperCase() === line && line.trim() ? 'yellow' : ''
    }));
  }

  // ── history (gestionado desde app.js) ──
  static _history() {
    // app.js inyectará el historial real
    return [{ text: '[Historia de comandos — ver panel o usar ↑↓]', color: 'gray' }];
  }

  // ── alias ──
  static _alias(args) {
    if (args.length === 0) {
      return [
        { text: "alias ll='ls -la'", color: 'gray' },
        { text: "alias la='ls -A'", color: 'gray' },
        { text: "alias grep='grep --color=auto'", color: 'gray' }
      ];
    }
    return [{ text: `alias: ${args.join(' ')} defined (simulado)`, color: 'green-d' }];
  }

  // ── help ──
  static _help() {
    return [
      { text: '╔══════════════════════════════════════════════════════╗', color: 'cyan' },
      { text: '║       DEBIAN LINUX SIMULATOR — Comandos              ║', color: 'cyan' },
      { text: '╚══════════════════════════════════════════════════════╝', color: 'cyan' },
      { text: '', color: '' },
      { text: '📂 ARCHIVOS Y DIRECTORIOS', color: 'yellow' },
      { text: '  pwd ls cd mkdir touch rm rmdir cp mv find tree', color: '' },
      { text: '', color: '' },
      { text: '📄 CONTENIDO', color: 'yellow' },
      { text: '  cat head tail wc grep echo   Redirección: > >>   Pipes: |', color: '' },
      { text: '', color: '' },
      { text: '🔐 PERMISOS Y USUARIOS', color: 'yellow' },
      { text: '  chmod chown stat su sudo whoami id passwd', color: '' },
      { text: '', color: '' },
      { text: '⚙️  SISTEMA', color: 'yellow' },
      { text: '  ps top df du free uname uptime date env', color: '' },
      { text: '', color: '' },
      { text: '📦 PAQUETES APT', color: 'yellow' },
      { text: '  apt update | apt install pkg | apt remove pkg | apt list', color: '' },
      { text: '  Paquetes: vim nano htop git curl wget python3 nginx tree', color: 'gray' },
      { text: '', color: '' },
      { text: '🌐 RED', color: 'yellow' },
      { text: '  ping ifconfig ssh curl wget   net on|off (toggle red)', color: '' },
      { text: '', color: '' },
      { text: '🗜️  COMPRESIÓN', color: 'yellow' },
      { text: '  tar -czf arch.tgz dir/ | tar -xzf arch.tgz', color: '' },
      { text: '  zip arch.zip file | unzip arch.zip', color: '' },
      { text: '', color: '' },
      { text: '⏱️  TAREAS', color: 'yellow' },
      { text: '  at TIME | crontab -l | crontab -e', color: '' },
      { text: '', color: '' },
      { text: '🎓 MODO EDUCATIVO: Clic en el botón [🎓 Ejercicios]', color: 'green' },
      { text: '🔄 RESET: Botón ⟳ Reset en la barra superior', color: 'green' },
      { text: '', color: '' }
    ];
  }
}
