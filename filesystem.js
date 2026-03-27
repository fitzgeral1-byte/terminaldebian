/**
 * filesystem.js
 * ═══════════════════════════════════════════════════════════
 * Sistema de archivos virtual tipo Linux.
 * Implementa una estructura de árbol en memoria con soporte
 * para rutas absolutas/relativas, permisos estilo Unix,
 * propietario y contenido de archivos.
 * ═══════════════════════════════════════════════════════════
 */

class VirtualFileSystem {

  constructor() {
    /**
     * El filesystem se representa como un árbol de objetos.
     * Cada nodo tiene:
     *   type: 'dir' | 'file'
     *   name: string
     *   children: {} (solo dirs)
     *   content: string (solo files)
     *   permissions: string (p.ej. "rwxr-xr-x")
     *   owner: string
     *   group: string
     *   size: number (bytes, calculado)
     *   mtime: Date
     */
    this.root = this._buildInitialFS();
    this.currentPath = '/home/alumno';

    // Archivos tar/zip virtuales en memoria
    this.archives = {};

    // Historial de operaciones para modo docente
    this.opLog = [];
  }

  // ───────────────────────────────────────────────────────
  // CONSTRUCCIÓN DEL SISTEMA DE ARCHIVOS INICIAL
  // ───────────────────────────────────────────────────────

  _buildInitialFS() {
    const now = new Date();

    const dir = (name, owner = 'root', perms = 'rwxr-xr-x', children = {}) => ({
      type: 'dir', name, owner, group: owner === 'root' ? 'root' : owner,
      permissions: perms, children, mtime: now
    });

    const file = (name, content = '', owner = 'root', perms = 'rw-r--r--') => ({
      type: 'file', name, owner, group: owner === 'root' ? 'root' : owner,
      permissions: perms, content, mtime: now,
      get size() { return this.content.length; }
    });

    return dir('/', 'root', 'rwxr-xr-x', {
      bin: dir('bin'),
      boot: dir('boot'),
      dev: dir('dev'),
      etc: dir('etc', 'root', 'rwxr-xr-x', {
        'hostname':     file('hostname', 'debian\n'),
        'passwd':       file('passwd', 'root:x:0:0:root:/root:/bin/bash\nalumno:x:1000:1000:alumno:/home/alumno:/bin/bash\n'),
        'os-release':   file('os-release', 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\nVERSION="12 (bookworm)"\n'),
        'apt':          dir('apt', 'root', 'rwxr-xr-x', {
          'sources.list': file('sources.list', 'deb http://deb.debian.org/debian bookworm main\ndeb http://security.debian.org/debian-security bookworm-security main\n')
        }),
        'network':      dir('network', 'root', 'rwxr-xr-x', {
          'interfaces':   file('interfaces', 'auto lo\niface lo inet loopback\nauto eth0\niface eth0 inet dhcp\n')
        })
      }),
      home: dir('home', 'root', 'rwxr-xr-x', {
        alumno: dir('alumno', 'alumno', 'rwx------', {
          '.bashrc':  file('.bashrc', '# ~/.bashrc: executed by bash(1) for non-login shells.\n\nexport PS1="\\u@\\h:\\w\\$ "\nalias ll="ls -la"\nalias la="ls -A"\n', 'alumno'),
          '.profile': file('.profile', '# ~/.profile: executed by the command interpreter for login shells.\nif [ -n "$BASH_VERSION" ]; then\n  if [ -f "$HOME/.bashrc" ]; then\n    . "$HOME/.bashrc"\n  fi\nfi\n', 'alumno'),
          'README.txt': file('README.txt', '¡Bienvenido al Simulador de Debian Linux!\n\nEste es tu directorio home. Podés crear archivos,\ncarpetas y practicar comandos de Linux aquí.\n\nEjemplos para empezar:\n  pwd        - ver tu ubicación actual\n  ls -la     - listar archivos\n  mkdir test - crear una carpeta\n  touch notas.txt - crear un archivo\n\n¡Buena suerte!\n', 'alumno')
        })
      }),
      lib: dir('lib'),
      proc: dir('proc', 'root', 'r-xr-xr-x', {
        'cpuinfo':  file('cpuinfo', 'processor\t: 0\nmodel name\t: Virtual CPU (Simulated)\ncpu MHz\t\t: 2400.000\ncache size\t: 4096 KB\n'),
        'meminfo':  file('meminfo', 'MemTotal:\t 2048000 kB\nMemFree:\t  512000 kB\nMemAvailable:\t  768000 kB\nSwapTotal:\t 1024000 kB\nSwapFree:\t  900000 kB\n'),
        'version':  file('version', 'Linux version 6.1.0-debian (gcc version 12.2.0) #1 SMP Debian 6.1.0\n')
      }),
      root: dir('root', 'root', 'rwx------', {
        '.bashrc': file('.bashrc', '# root .bashrc\nexport PS1="\\u@\\h:\\w# "\n')
      }),
      sys: dir('sys'),
      tmp: dir('tmp', 'root', 'rwxrwxrwx', {}),
      usr: dir('usr', 'root', 'rwxr-xr-x', {
        bin: dir('bin'),
        lib: dir('lib'),
        local: dir('local', 'root', 'rwxr-xr-x', {
          bin: dir('bin'),
          lib: dir('lib')
        }),
        share: dir('share', 'root', 'rwxr-xr-x', {
          doc: dir('doc')
        })
      }),
      var: dir('var', 'root', 'rwxr-xr-x', {
        log: dir('log', 'root', 'rwxr-x---', {
          'syslog':   file('syslog', 'Nov  1 00:00:01 debian kernel: Booting Linux 6.1.0\nNov  1 00:00:02 debian kernel: Loaded modules\nNov  1 00:00:05 debian systemd: Started Login Service\n'),
          'auth.log': file('auth.log', 'Nov  1 00:01:22 debian login[891]: pam_unix(login:session): session opened for user alumno\n')
        }),
        lib: dir('lib'),
        tmp: dir('tmp', 'root', 'rwxrwxrwx')
      })
    });
  }

  // ───────────────────────────────────────────────────────
  // RESOLUCIÓN DE RUTAS
  // ───────────────────────────────────────────────────────

  /**
   * Resuelve una ruta (relativa o absoluta) a ruta absoluta.
   * Maneja: . .. ~ y rutas absolutas/relativas
   */
  resolvePath(pathStr, basePath) {
    if (!pathStr || pathStr === '') return basePath || this.currentPath;
    const base = basePath || this.currentPath;

    // Expandir ~ (home del usuario actual)
    if (pathStr === '~') return '/home/alumno';
    if (pathStr.startsWith('~/')) pathStr = '/home/alumno/' + pathStr.slice(2);

    // Si es relativa, combinar con base
    const combined = pathStr.startsWith('/') ? pathStr : base + '/' + pathStr;

    // Normalizar segmentos (resolver . y ..)
    const parts = combined.split('/').filter(Boolean);
    const resolved = [];
    for (const part of parts) {
      if (part === '.') continue;
      if (part === '..') { resolved.pop(); }
      else { resolved.push(part); }
    }

    return '/' + resolved.join('/');
  }

  /**
   * Obtiene el nodo del filesystem en la ruta dada.
   * Retorna null si no existe.
   */
  getNode(pathStr, basePath) {
    const abs = this.resolvePath(pathStr, basePath);
    if (abs === '/') return this.root;

    const parts = abs.split('/').filter(Boolean);
    let node = this.root;
    for (const part of parts) {
      if (node.type !== 'dir' || !node.children[part]) return null;
      node = node.children[part];
    }
    return node;
  }

  /**
   * Obtiene el nodo padre y el nombre del último segmento.
   */
  getParentAndName(pathStr, basePath) {
    const abs = this.resolvePath(pathStr, basePath);
    const lastSlash = abs.lastIndexOf('/');
    const parentPath = lastSlash === 0 ? '/' : abs.slice(0, lastSlash);
    const name = abs.slice(lastSlash + 1);
    const parent = this.getNode(parentPath);
    return { parent, name, parentPath };
  }

  // ───────────────────────────────────────────────────────
  // OPERACIONES BÁSICAS DEL FS
  // ───────────────────────────────────────────────────────

  /** mkdir: crea un directorio */
  mkdir(pathStr, options = {}, currentUser = 'alumno') {
    const { parent, name } = this.getParentAndName(pathStr);
    if (!parent) return { ok: false, err: `mkdir: cannot create directory '${pathStr}': No such file or directory` };
    if (parent.type !== 'dir') return { ok: false, err: `mkdir: '${pathStr}': Not a directory` };
    if (parent.children[name]) return { ok: false, err: `mkdir: cannot create directory '${pathStr}': File exists` };

    // Verificar permiso de escritura en padre (simplified)
    if (currentUser !== 'root' && parent.owner !== currentUser && !parent.permissions.includes('w')) {
      return { ok: false, err: `mkdir: cannot create directory '${pathStr}': Permission denied` };
    }

    parent.children[name] = {
      type: 'dir', name, owner: currentUser,
      group: currentUser, permissions: 'rwxr-xr-x',
      children: {}, mtime: new Date()
    };
    this._log(`mkdir ${pathStr}`);
    return { ok: true };
  }

  /** touch: crea archivo vacío o actualiza mtime */
  touch(pathStr, currentUser = 'alumno') {
    const { parent, name } = this.getParentAndName(pathStr);
    if (!parent) return { ok: false, err: `touch: cannot touch '${pathStr}': No such file or directory` };
    if (parent.type !== 'dir') return { ok: false, err: `touch: '${pathStr}': Not a directory` };

    if (parent.children[name]) {
      parent.children[name].mtime = new Date();
    } else {
      parent.children[name] = {
        type: 'file', name, owner: currentUser,
        group: currentUser, permissions: 'rw-r--r--',
        content: '', mtime: new Date(),
        get size() { return this.content.length; }
      };
    }
    this._log(`touch ${pathStr}`);
    return { ok: true };
  }

  /** rm: elimina archivo o directorio */
  rm(pathStr, options = {}, currentUser = 'alumno') {
    const abs = this.resolvePath(pathStr);
    if (abs === '/') return { ok: false, err: `rm: it is dangerous to operate recursively on '/'` };

    const { parent, name } = this.getParentAndName(pathStr);
    if (!parent || !parent.children[name]) {
      return { ok: false, err: `rm: cannot remove '${pathStr}': No such file or directory` };
    }
    const node = parent.children[name];

    // Verificar permisos
    if (currentUser !== 'root' && node.owner !== currentUser) {
      return { ok: false, err: `rm: cannot remove '${pathStr}': Permission denied` };
    }

    if (node.type === 'dir') {
      if (!options.recursive) {
        if (Object.keys(node.children).length > 0)
          return { ok: false, err: `rm: cannot remove '${pathStr}': Is a directory (use -r)` };
      }
    }

    delete parent.children[name];
    this._log(`rm ${pathStr}`);
    return { ok: true };
  }

  /** cp: copia archivo o directorio */
  cp(src, dest, options = {}, currentUser = 'alumno') {
    const srcNode = this.getNode(src);
    if (!srcNode) return { ok: false, err: `cp: '${src}': No such file or directory` };

    const destNode = this.getNode(dest);
    let destParent, destName;

    if (destNode && destNode.type === 'dir') {
      // Copiar dentro del directorio destino
      destParent = destNode;
      destName = srcNode.name;
    } else {
      const p = this.getParentAndName(dest);
      destParent = p.parent;
      destName = p.name;
    }

    if (!destParent) return { ok: false, err: `cp: '${dest}': No such file or directory` };

    // Copia profunda
    destParent.children[destName] = this._deepCopy(srcNode, destName, currentUser);
    this._log(`cp ${src} ${dest}`);
    return { ok: true };
  }

  /** mv: mueve/renombra */
  mv(src, dest, currentUser = 'alumno') {
    const srcResult = this.getParentAndName(src);
    if (!srcResult.parent || !srcResult.parent.children[srcResult.name]) {
      return { ok: false, err: `mv: cannot stat '${src}': No such file or directory` };
    }

    const srcNode = srcResult.parent.children[srcResult.name];
    if (currentUser !== 'root' && srcNode.owner !== currentUser) {
      return { ok: false, err: `mv: cannot move '${src}': Permission denied` };
    }

    const destNode = this.getNode(dest);
    let destParent, destName;

    if (destNode && destNode.type === 'dir') {
      destParent = destNode;
      destName = srcNode.name;
    } else {
      const p = this.getParentAndName(dest);
      destParent = p.parent;
      destName = p.name;
    }

    if (!destParent) return { ok: false, err: `mv: '${dest}': No such file or directory` };

    destParent.children[destName] = srcNode;
    srcNode.name = destName;
    delete srcResult.parent.children[srcResult.name];
    this._log(`mv ${src} ${dest}`);
    return { ok: true };
  }

  /** Escribe contenido en un archivo (para redirecciones > y >>) */
  writeFile(pathStr, content, append = false, currentUser = 'alumno') {
    let node = this.getNode(pathStr);
    if (!node) {
      const res = this.touch(pathStr, currentUser);
      if (!res.ok) return res;
      node = this.getNode(pathStr);
    }
    if (node.type !== 'file') return { ok: false, err: `'${pathStr}': Is a directory` };

    if (currentUser !== 'root' && node.owner !== currentUser) {
      // Verificar write bit para otros
      const perms = node.permissions;
      if (!perms[6] || perms[6] === '-') {
        return { ok: false, err: `bash: ${pathStr}: Permission denied` };
      }
    }

    node.content = append ? node.content + content : content;
    node.mtime = new Date();
    return { ok: true };
  }

  /** Lee contenido de un archivo */
  readFile(pathStr, currentUser = 'alumno') {
    const node = this.getNode(pathStr);
    if (!node) return { ok: false, err: `'${pathStr}': No such file or directory` };
    if (node.type !== 'file') return { ok: false, err: `'${pathStr}': Is a directory` };

    // Verificar permiso de lectura (simplificado)
    if (currentUser !== 'root' && node.owner !== currentUser) {
      const perms = node.permissions;
      if (!perms[3] || perms[3] === '-') {
        return { ok: false, err: `'${pathStr}': Permission denied` };
      }
    }
    return { ok: true, content: node.content };
  }

  /** chmod: cambia permisos */
  chmod(mode, pathStr, currentUser = 'alumno') {
    const node = this.getNode(pathStr);
    if (!node) return { ok: false, err: `chmod: cannot access '${pathStr}': No such file or directory` };
    if (currentUser !== 'root' && node.owner !== currentUser) {
      return { ok: false, err: `chmod: changing permissions of '${pathStr}': Operation not permitted` };
    }
    // Convertir modo octal a string rwx
    if (/^[0-7]{3,4}$/.test(mode)) {
      node.permissions = this._octalToRwx(mode);
    } else {
      // Modo simbólico básico: a+x, u-w, etc.
      node.permissions = this._applySymbolicMode(mode, node.permissions);
    }
    node.mtime = new Date();
    this._log(`chmod ${mode} ${pathStr}`);
    return { ok: true };
  }

  /** chown: cambia propietario */
  chown(ownerSpec, pathStr, currentUser = 'alumno') {
    if (currentUser !== 'root') {
      return { ok: false, err: `chown: changing ownership of '${pathStr}': Operation not permitted` };
    }
    const node = this.getNode(pathStr);
    if (!node) return { ok: false, err: `chown: cannot access '${pathStr}': No such file or directory` };

    const [newOwner, newGroup] = ownerSpec.split(':');
    if (newOwner) node.owner = newOwner;
    if (newGroup) node.group = newGroup;
    this._log(`chown ${ownerSpec} ${pathStr}`);
    return { ok: true };
  }

  /** ls: lista contenido de un directorio */
  ls(pathStr, options = {}, currentUser = 'alumno') {
    const target = pathStr ? this.getNode(pathStr) : this.getNode(this.currentPath);
    if (!target) return { ok: false, err: `ls: cannot access '${pathStr}': No such file or directory` };

    // Si es un archivo, listarlo directamente
    if (target.type === 'file') {
      return { ok: true, entries: [target], isDir: false };
    }

    let entries = Object.values(target.children);

    // Incluir . y .. si -a
    if (options.all) {
      const parent = this.getNode(this.resolvePath('..', this.currentPath)) || this.root;
      entries = [
        { type: 'dir', name: '.', owner: target.owner, permissions: target.permissions, mtime: target.mtime, children: {} },
        { type: 'dir', name: '..', owner: parent.owner, permissions: parent.permissions, mtime: parent.mtime, children: {} },
        ...entries
      ];
    } else {
      // Sin -a: ocultar dotfiles
      if (!options.all) entries = entries.filter(e => !e.name.startsWith('.'));
    }

    // Ordenar: directorios primero, luego archivos, todo alfabético
    entries.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return { ok: true, entries, isDir: true };
  }

  /** find: busca archivos recursivamente */
  find(startPath, options = {}) {
    const startNode = this.getNode(startPath);
    if (!startNode) return { ok: false, err: `find: '${startPath}': No such file or directory` };

    const results = [];
    const absStart = this.resolvePath(startPath);

    const search = (node, currentAbs) => {
      // Filtrar por nombre si se especificó -name
      if (options.name) {
        const pattern = options.name.replace(/\*/g, '.*').replace(/\?/g, '.');
        const regex = new RegExp('^' + pattern + '$', 'i');
        if (regex.test(node.name)) results.push(currentAbs);
      } else {
        results.push(currentAbs);
      }
      if (node.type === 'dir') {
        for (const [childName, child] of Object.entries(node.children)) {
          search(child, currentAbs + (currentAbs === '/' ? '' : '/') + childName);
        }
      }
    };

    // No incluir el nodo raíz de búsqueda si se especificó nombre
    if (options.name) {
      search(startNode, absStart);
    } else {
      results.push(absStart);
      if (startNode.type === 'dir') {
        for (const [childName, child] of Object.entries(startNode.children)) {
          search(child, absStart + (absStart === '/' ? '' : '/') + childName);
        }
      }
    }

    return { ok: true, results };
  }

  /** df: espacio en disco (simulado) */
  df() {
    return {
      ok: true,
      data: [
        { filesystem: '/dev/sda1', size: '20G', used: '4.2G', avail: '15G', pct: '22%', mount: '/' },
        { filesystem: 'tmpfs',     size: '512M', used: '1.2M', avail: '511M', pct: '1%', mount: '/tmp' },
        { filesystem: '/dev/sda2', size: '8G',   used: '2.1G', avail: '5.9G', pct: '26%', mount: '/home' }
      ]
    };
  }

  // ───────────────────────────────────────────────────────
  // CAMBIO DE DIRECTORIO
  // ───────────────────────────────────────────────────────

  cd(pathStr, currentUser = 'alumno') {
    const target = pathStr || '/home/' + currentUser;
    const abs = this.resolvePath(target);
    const node = this.getNode(abs);

    if (!node) return { ok: false, err: `bash: cd: ${target}: No such file or directory` };
    if (node.type !== 'dir') return { ok: false, err: `bash: cd: ${target}: Not a directory` };

    // Verificar permiso de ejecución (x) en el directorio
    if (currentUser !== 'root' && node.owner !== currentUser) {
      if (!node.permissions.includes('x')) {
        return { ok: false, err: `bash: cd: ${target}: Permission denied` };
      }
    }

    this.currentPath = abs;
    return { ok: true, path: abs };
  }

  // ───────────────────────────────────────────────────────
  // COMPRESIÓN VIRTUAL (tar, zip)
  // ───────────────────────────────────────────────────────

  tarCreate(archiveName, sourcePath) {
    const node = this.getNode(sourcePath);
    if (!node) return { ok: false, err: `tar: ${sourcePath}: No such file or directory` };
    this.archives[archiveName] = { type: 'tar', source: sourcePath, node: this._deepCopy(node, node.name, node.owner) };
    // Crear el archivo en el FS
    const { parent, name } = this.getParentAndName(archiveName);
    if (parent) {
      parent.children[name] = {
        type: 'file', name, owner: 'alumno', group: 'alumno',
        permissions: 'rw-r--r--', content: `[ARCHIVO TAR: ${sourcePath}]`, mtime: new Date(),
        get size() { return this.content.length; }
      };
    }
    return { ok: true };
  }

  tarExtract(archiveName, destPath) {
    const archiveFile = this.getNode(archiveName);
    if (!archiveFile) return { ok: false, err: `tar: ${archiveName}: No such file or directory` };
    if (!this.archives[this.resolvePath(archiveName)]) {
      // Intentar con ruta absoluta como key
      const absKey = this.resolvePath(archiveName);
      if (!this.archives[absKey]) {
        // Crear un directorio simulado de extracción
        const destNode = destPath ? this.getNode(destPath) : this.getNode(this.currentPath);
        if (!destNode) return { ok: false, err: `tar: ${destPath}: No such file or directory` };
        const baseName = archiveName.replace(/\.tar\.gz|\.tgz|\.tar/, '');
        const extractedName = baseName.split('/').pop();
        if (!destNode.children[extractedName]) {
          destNode.children[extractedName] = {
            type: 'dir', name: extractedName, owner: 'alumno', group: 'alumno',
            permissions: 'rwxr-xr-x', children: {
              'extracted.txt': {
                type: 'file', name: 'extracted.txt', owner: 'alumno', group: 'alumno',
                permissions: 'rw-r--r--', content: `Contenido extraído de ${archiveName}\n`, mtime: new Date(),
                get size() { return this.content.length; }
              }
            }, mtime: new Date()
          };
        }
        return { ok: true, msg: `${archiveName}: extracted to ./${extractedName}/` };
      }
    }
    return { ok: true, msg: `${archiveName}: decompressed and extracted` };
  }

  zipCreate(archiveName, files) {
    const { parent, name } = this.getParentAndName(archiveName);
    if (!parent) return { ok: false, err: `zip: cannot create ${archiveName}` };
    parent.children[name] = {
      type: 'file', name, owner: 'alumno', group: 'alumno',
      permissions: 'rw-r--r--', content: `[ZIP: ${files.join(', ')}]`, mtime: new Date(),
      get size() { return this.content.length; }
    };
    return { ok: true };
  }

  zipExtract(archiveName) {
    const node = this.getNode(archiveName);
    if (!node) return { ok: false, err: `unzip: cannot find or open ${archiveName}` };
    const dir = this.getNode(this.currentPath);
    const baseName = archiveName.replace('.zip', '').split('/').pop();
    dir.children[baseName + '_extracted'] = {
      type: 'dir', name: baseName + '_extracted', owner: 'alumno', group: 'alumno',
      permissions: 'rwxr-xr-x',
      children: {
        'README.txt': {
          type: 'file', name: 'README.txt', owner: 'alumno', group: 'alumno',
          permissions: 'rw-r--r--', content: `Extraído de ${archiveName}\n`, mtime: new Date(),
          get size() { return this.content.length; }
        }
      }, mtime: new Date()
    };
    return { ok: true };
  }

  // ───────────────────────────────────────────────────────
  // UTILIDADES INTERNAS
  // ───────────────────────────────────────────────────────

  /** Convierte modo octal a string de permisos rwx */
  _octalToRwx(octal) {
    const digits = octal.slice(-3);
    const map = { '0':'---','1':'--x','2':'-w-','3':'-wx','4':'r--','5':'r-x','6':'rw-','7':'rwx' };
    return (map[digits[0]] || '---') + (map[digits[1]] || '---') + (map[digits[2]] || '---');
  }

  /** Aplica modo simbólico básico (a+x, u-w, etc.) */
  _applySymbolicMode(mode, current) {
    // Simplificado: solo maneja a+x, a-x, +x, -x
    if (mode.includes('+x')) return current.slice(0,2) + 'x' + current.slice(3,5) + 'x' + current.slice(6,8) + 'x';
    if (mode.includes('-x')) return current.replace(/x/g, '-');
    if (mode.includes('+w')) return 'rw-' + current.slice(3);
    if (mode.includes('-w')) return current[0] + '-' + current.slice(2);
    return current;
  }

  /** Copia profunda de un nodo */
  _deepCopy(node, newName, newOwner) {
    if (node.type === 'file') {
      return { type: 'file', name: newName || node.name, owner: newOwner || node.owner,
        group: node.group, permissions: node.permissions, content: node.content, mtime: new Date(),
        get size() { return this.content.length; } };
    }
    const childrenCopy = {};
    for (const [k, v] of Object.entries(node.children)) {
      childrenCopy[k] = this._deepCopy(v, k, null);
    }
    return { type: 'dir', name: newName || node.name, owner: newOwner || node.owner,
      group: node.group, permissions: node.permissions, children: childrenCopy, mtime: new Date() };
  }

  /** Obtiene el path "home" del usuario actual */
  getHomePath(username) {
    return username === 'root' ? '/root' : '/home/' + username;
  }

  /** Formatea path para mostrar en prompt (~ para home) */
  formatPathForPrompt(path, username) {
    const home = this.getHomePath(username);
    if (path === home) return '~';
    if (path.startsWith(home + '/')) return '~' + path.slice(home.length);
    return path;
  }

  /** Serializa el FS para localStorage */
  serialize() {
    return JSON.stringify(this._serializeNode(this.root));
  }

  _serializeNode(node) {
    if (node.type === 'file') {
      return { type:'file', name:node.name, owner:node.owner, group:node.group,
        permissions:node.permissions, content:node.content };
    }
    const children = {};
    for (const [k, v] of Object.entries(node.children)) {
      children[k] = this._serializeNode(v);
    }
    return { type:'dir', name:node.name, owner:node.owner, group:node.group,
      permissions:node.permissions, children };
  }

  /** Registra operación para el log */
  _log(op) {
    this.opLog.push({ time: new Date(), op });
  }

  /** Reset al estado inicial */
  reset() {
    this.root = this._buildInitialFS();
    this.currentPath = '/home/alumno';
    this.archives = {};
    this.opLog = [];
  }
}

// Exportar instancia global
const vfs = new VirtualFileSystem();
