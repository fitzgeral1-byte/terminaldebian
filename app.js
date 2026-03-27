/**
 * app.js
 * ═══════════════════════════════════════════════════════════
 * Controlador principal de la aplicación.
 * Maneja: motor de terminal, historial, autocompletado,
 * sistema educativo, localStorage y reloj.
 * ═══════════════════════════════════════════════════════════
 */

// ─────────────────────────────────────────────────────────
// ESTADO DE LA APLICACIÓN
// ─────────────────────────────────────────────────────────
const appState = {
  // Historial de comandos (↑↓)
  history: [],
  historyIndex: -1,
  historyTemp: '',        // Guarda el comando actual al navegar

  // Estado del panel educativo
  eduLevel: 'basic',
  activeExercise: null,
  completedExercises: new Set(),
  totalPoints: 0,
  progressLog: [],

  // Estado de la terminal
  isProcessing: false,    // Previene entrada mientras se procesa
  isPasswordMode: false,  // Oculta texto en campos de contraseña
  pendingAction: null,    // Acción pendiente (su/sudo esperando password)

  // Colores activos según usuario (para prompt)
  promptClass: ''
};

// ─────────────────────────────────────────────────────────
// DEFINICIÓN DE EJERCICIOS EDUCATIVOS
// ─────────────────────────────────────────────────────────
const EXERCISES = {
  basic: [
    {
      id: 'b1', title: 'Explorando el sistema',
      desc: 'Mostrá en qué directorio estás actualmente.',
      hint: 'Usá el comando que muestra el "Print Working Directory".',
      check: (cmd) => cmd.trim() === 'pwd',
      points: 10
    },
    {
      id: 'b2', title: 'Listar archivos',
      desc: 'Listá todos los archivos del directorio actual, incluyendo los ocultos.',
      hint: 'ls con la opción -a muestra archivos ocultos (los que empiezan con .)',
      check: (cmd) => /^ls\s+(-\w*a\w*|--all)/.test(cmd) || cmd === 'ls -la' || cmd === 'ls -al',
      points: 10
    },
    {
      id: 'b3', title: 'Crear directorio',
      desc: 'Creá un directorio llamado "mis_practicas" en tu home.',
      hint: 'Usá mkdir seguido del nombre del directorio.',
      check: (cmd) => /^mkdir\s+.*mis_practicas/.test(cmd),
      points: 15
    },
    {
      id: 'b4', title: 'Crear archivo',
      desc: 'Creá un archivo vacío llamado "notas.txt".',
      hint: 'El comando touch crea archivos vacíos.',
      check: (cmd) => /^touch\s+.*notas\.txt/.test(cmd),
      points: 15
    },
    {
      id: 'b5', title: 'Ver contenido',
      desc: 'Mostrá el contenido del archivo README.txt en tu home.',
      hint: 'El comando cat muestra el contenido de archivos.',
      check: (cmd) => /^cat\s+.*README\.txt/.test(cmd),
      points: 10
    },
    {
      id: 'b6', title: 'Escribir en archivo',
      desc: 'Escribí "Hola Debian" en el archivo notas.txt.',
      hint: 'Usá: echo "Hola Debian" > notas.txt',
      check: (cmd) => /echo.*Hola Debian.*>.*notas\.txt/.test(cmd) || /echo.*>.*notas\.txt/.test(cmd),
      points: 20
    }
  ],
  intermediate: [
    {
      id: 'i1', title: 'Copiar archivo',
      desc: 'Copiá el archivo README.txt a la carpeta /tmp con el nombre backup.txt.',
      hint: 'cp origen destino — el destino puede ser una ruta completa.',
      check: (cmd) => /^cp\s+.*README\.txt\s+\/tmp\/backup\.txt/.test(cmd),
      points: 20
    },
    {
      id: 'i2', title: 'Mover y renombrar',
      desc: 'Renombrá el archivo notas.txt a apuntes.txt.',
      hint: 'mv sirve tanto para mover como para renombrar.',
      check: (cmd) => /^mv\s+.*notas\.txt\s+.*apuntes\.txt/.test(cmd),
      points: 20
    },
    {
      id: 'i3', title: 'Buscar archivo',
      desc: 'Buscá todos los archivos .txt en el directorio /home.',
      hint: 'find /home -name "*.txt"',
      check: (cmd) => /^find\s+\/home\s+-name\s+["\']?\*\.txt/.test(cmd),
      points: 25
    },
    {
      id: 'i4', title: 'Filtrar con grep',
      desc: 'Buscá la palabra "alumno" en el archivo /etc/passwd.',
      hint: 'grep patrón archivo',
      check: (cmd) => /^grep\s+.*alumno.*\/etc\/passwd/.test(cmd),
      points: 25
    },
    {
      id: 'i5', title: 'Comprimir directorio',
      desc: 'Comprimí la carpeta mis_practicas en un archivo llamado backup.tar.gz.',
      hint: 'tar -czf backup.tar.gz mis_practicas/',
      check: (cmd) => /^tar\s+.*c.*z.*f.*backup\.tar\.gz.*mis_practicas/.test(cmd) || /^tar\s+.*mis_practicas.*backup\.tar\.gz/.test(cmd),
      points: 30
    },
    {
      id: 'i6', title: 'Permisos básicos',
      desc: 'Dá permisos de ejecución al archivo notas.txt (o apuntes.txt).',
      hint: 'chmod +x archivo — o usa notación octal como 755.',
      check: (cmd) => /^chmod\s+(\+x|755|744|7[0-7][0-7])\s+/.test(cmd),
      points: 25
    }
  ],
  advanced: [
    {
      id: 'a1', title: 'Pipeline con grep y wc',
      desc: 'Contá cuántas líneas del archivo /etc/passwd contienen "home".',
      hint: 'cat /etc/passwd | grep "home" | wc -l',
      check: (cmd) => /cat.*passwd.*grep.*home.*wc/.test(cmd) || /grep.*home.*\/etc\/passwd.*wc/.test(cmd),
      points: 35
    },
    {
      id: 'a2', title: 'Instalar paquete con sudo',
      desc: 'Instalá el paquete "htop" usando sudo apt install.',
      hint: 'sudo apt install htop (necesitarás tu contraseña: 1234)',
      check: (cmd) => /^sudo\s+apt(-get)?\s+install\s+htop/.test(cmd),
      points: 40
    },
    {
      id: 'a3', title: 'Cambiar propietario',
      desc: 'Como root, cambiá el propietario de /tmp a alumno:alumno.',
      hint: 'Hacé su root primero, luego: chown alumno:alumno /tmp',
      check: (cmd) => /^chown\s+alumno:alumno\s+\/tmp/.test(cmd),
      points: 35
    },
    {
      id: 'a4', title: 'Script con redirección',
      desc: 'Guardá la salida de "ls -la" en un archivo llamado listado.txt.',
      hint: 'Usá redirección: ls -la > listado.txt',
      check: (cmd) => /^ls\s+-\w*l\w*\s*>.*listado\.txt/.test(cmd) || /^ls\s+>.*listado\.txt/.test(cmd),
      points: 30
    },
    {
      id: 'a5', title: 'Permisos avanzados',
      desc: 'Creá un script llamado run.sh y dale permisos 755 con notación octal.',
      hint: 'touch run.sh && chmod 755 run.sh',
      check: (cmd) => /^chmod\s+755\s+.*run\.sh/.test(cmd),
      points: 40
    },
    {
      id: 'a6', title: 'Comprimir y verificar',
      desc: 'Creá un zip del directorio /etc/network y descomprimilo en /tmp.',
      hint: 'zip network.zip /etc/network/interfaces; unzip network.zip -d /tmp',
      check: (cmd) => /^zip\s+.*\.zip/.test(cmd) || /^unzip\s+.*\.zip/.test(cmd),
      points: 45
    }
  ]
};

// ─────────────────────────────────────────────────────────
// INICIALIZACIÓN
// ─────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  // Cargar estado guardado en localStorage
  loadFromStorage();

  // Iniciar secuencia de boot
  bootSequence();

  // Configurar reloj
  updateClock();
  setInterval(updateClock, 1000);

  // Configurar indicador de red
  updateNetIndicator();

  // Renderizar ejercicios del nivel inicial
  renderExercises();
  updateProgressStats();

  // Enfocar input al hacer clic en la terminal
  document.getElementById('terminal-output').addEventListener('click', focusInput);
  document.getElementById('terminal-pane').addEventListener('click', focusInput);
});

// ─────────────────────────────────────────────────────────
// SECUENCIA DE BOOT (animación inicial)
// ─────────────────────────────────────────────────────────

async function bootSequence() {
  const bootLines = [
    { text: 'BIOS v2.3.4 — Iniciando POST...', color: 'gray', delay: 60 },
    { text: 'Memoria RAM: 2048 MB OK', color: 'gray', delay: 80 },
    { text: 'Iniciando GRUB 2.06...', color: 'gray', delay: 100 },
    { text: '', color: '', delay: 50 },
    { text: 'Debian GNU/Linux 12 (bookworm)', color: 'cyan', delay: 200, bold: true },
    { text: 'Kernel 6.1.0-debian cargando...', color: 'green-d', delay: 100 },
    { text: 'Montando sistemas de archivos... [ OK ]', color: 'green', delay: 120 },
    { text: 'Iniciando systemd... [ OK ]', color: 'green', delay: 100 },
    { text: 'Iniciando servicios de red... [ OK ]', color: 'green', delay: 80 },
    { text: 'Iniciando sshd... [ OK ]', color: 'green', delay: 60 },
    { text: 'Iniciando cron... [ OK ]', color: 'green', delay: 60 },
    { text: '', color: '', delay: 50 },
    { text: 'Debian GNU/Linux 12 debian tty1', color: 'white', delay: 200, bold: true },
    { text: '', color: '', delay: 100 },
  ];

  setInputEnabled(false);

  for (const line of bootLines) {
    await sleep(line.delay);
    appendLine(line.text, line.color + (line.bold ? ' bold' : ''));
  }

  // Mostrar prompt de login
  setInputEnabled(true);
  setPrompt('login: ');
  setPasswordMode(false);
  focusInput();
}

// ─────────────────────────────────────────────────────────
// MOTOR DE ENTRADA: manejo de teclas
// ─────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('terminal-input');

  input.addEventListener('keydown', async (e) => {
    if (appState.isProcessing) { e.preventDefault(); return; }

    switch (e.key) {
      case 'Enter':
        e.preventDefault();
        await handleEnter();
        break;

      case 'ArrowUp':
        e.preventDefault();
        navigateHistory(-1);
        break;

      case 'ArrowDown':
        e.preventDefault();
        navigateHistory(1);
        break;

      case 'Tab':
        e.preventDefault();
        handleTab();
        break;

      case 'c':
        if (e.ctrlKey) {
          e.preventDefault();
          handleCtrlC();
        }
        break;

      case 'l':
        if (e.ctrlKey) {
          e.preventDefault();
          clearTerminal();
        }
        break;

      case 'u':
        if (e.ctrlKey) {
          e.preventDefault();
          input.value = '';
        }
        break;
    }
  });
});

// ─────────────────────────────────────────────────────────
// MANEJO DEL ENTER
// ─────────────────────────────────────────────────────────

async function handleEnter() {
  const input = document.getElementById('terminal-input');
  const rawValue = input.value;
  const value = rawValue.trim();

  // Limpiar campo de entrada
  input.value = '';
  appState.isProcessing = true;

  const phase = auth.loginState.phase;

  // ── FASE: ENTRADA DE CONTRASEÑA ──
  if (appState.isPasswordMode) {
    // Mostrar asteriscos o nada en el output (nunca la contraseña)
    echoCommand('', true);  // Sin echo de password
    setPasswordMode(false);

    if (phase === 'password') {
      // Login inicial
      const result = auth.processLoginInput(rawValue);
      if (result.ok) {
        appendLine('', '');
        appendLine(result.welcomeMessage, 'green-d');
        updatePrompt();
        updateWindowTitle();
        // Verificar ejercicio activo
        checkExerciseCompletion('login', auth.currentUser);
      } else {
        if (result.error) appendLine(result.error, 'red');
        setPrompt(result.prompt || 'login: ');
      }

    } else if (phase === 'su_password') {
      const result = auth.processSuPassword(rawValue);
      if (result.ok) {
        updatePrompt();
        updateWindowTitle();
        appendLine('', '');
      } else {
        appendLine(result.error, 'red');
        updatePrompt();
      }

    } else if (phase === 'sudo_password') {
      const result = auth.processSudoPassword(rawValue);
      if (result.ok) {
        // Ejecutar el comando pendiente como root
        const prevUser = auth.session.currentUser;
        auth.session.currentUser = 'root';
        const output = await CommandExecutor.execute(result.command, 'root');
        auth.session.currentUser = prevUser;
        renderOutput(output);
        checkExerciseCompletion(result.command, auth.currentUser);
        updatePrompt();
      } else {
        appendLine(result.error, 'red');
        updatePrompt();
      }
    }

    scrollToBottom();
    appState.isProcessing = false;
    focusInput();
    return;
  }

  // ── FASE: USERNAME (login) ──
  if (phase === 'username') {
    echoCommand(rawValue);
    if (!value) { appendLine('', ''); appState.isProcessing = false; return; }
    const result = auth.processLoginInput(value);
    if (result.next === 'password') {
      setPasswordMode(true);
      setPrompt(result.prompt);
    }
    scrollToBottom();
    appState.isProcessing = false;
    focusInput();
    return;
  }

  // ── FASE: LOGGED IN — procesar comando ──
  if (!value) {
    echoCommand('');
    scrollToBottom();
    appState.isProcessing = false;
    focusInput();
    return;
  }

  // Guardar en historial
  addToHistory(value);

  // Echo del comando en la terminal
  echoCommand(value);

  // Manejar acciones especiales que requieren interacción
  if (appState.pendingAction) {
    // Limpiar acción pendiente
    appState.pendingAction = null;
  }

  try {
    // Ejecutar comando a través del CommandExecutor
    const output = await CommandExecutor.execute(value, auth.currentUser);
    renderOutput(output, value);

    // Verificar ejercicios educativos
    if (auth.isLoggedIn) {
      checkExerciseCompletion(value, auth.currentUser);
      saveToStorage();
    }

  } catch (err) {
    appendLine(`bash: error interno: ${err.message}`, 'red');
    console.error('Command error:', err);
  }

  updatePrompt();
  scrollToBottom();
  appState.isProcessing = false;
  focusInput();
}

// ─────────────────────────────────────────────────────────
// RENDERIZADO DE OUTPUT
// ─────────────────────────────────────────────────────────

/**
 * Renderiza el array de líneas devuelto por los comandos.
 * Maneja side effects: clear, switchUser, logout, needPassword
 */
async function renderOutput(output, originalCmd = '') {
  for (const item of output) {
    if (!item) continue;

    // ── Side effects especiales ──

    if (item.clear) { clearTerminal(); continue; }

    if (item.logout) {
      appendLine('', '');
      appendLine('logout', 'gray');
      appendLine('', '');
      // Reiniciar al login
      setTimeout(() => {
        appendLine('Debian GNU/Linux 12 debian tty1', 'cyan bold');
        appendLine('', '');
        setPrompt('login: ');
        setPasswordMode(false);
        auth.startLogin();
      }, 300);
      continue;
    }

    if (item.switchUser) {
      updatePrompt();
      updateWindowTitle();
      appendLine('', '');
      continue;
    }

    if (item.needPassword) {
      setPasswordMode(true);
      setPrompt(item.passwordPrompt);
      // Registrar contexto para procesar cuando llegue la contraseña
      if (item.suTarget) auth.loginState.phase = 'su_password';
      if (item.sudoCommand) auth.loginState.phase = 'sudo_password';
      continue;
    }

    // ── Renderizar línea de texto normal ──
    if (item.text !== undefined) {
      appendLine(item.text, item.color || '');
    }
  }
}

// ─────────────────────────────────────────────────────────
// FUNCIONES DE TERMINAL UI
// ─────────────────────────────────────────────────────────

/**
 * Agrega una línea de texto al output de la terminal.
 */
function appendLine(text, colorClass = '') {
  const output = document.getElementById('terminal-output');
  const line = document.createElement('div');
  line.className = 'term-line' + (colorClass ? ' ' + colorClass : '');

  // Si el texto está vacío, es una línea en blanco
  if (!text && text !== 0) {
    line.className += ' empty';
    line.innerHTML = '&nbsp;';
  } else {
    // Escapar HTML pero respetar caracteres de control del simulador
    line.textContent = text;
  }

  output.appendChild(line);
}

/**
 * Echo del comando que el usuario escribió (con prompt).
 */
function echoCommand(cmd, isPassword = false) {
  if (!auth.isLoggedIn) return;

  const output = document.getElementById('terminal-output');
  const line = document.createElement('div');
  line.className = 'term-line command-echo';

  const promptSpan = document.createElement('span');
  promptSpan.className = 'prompt-part' + (auth.isRoot ? ' root' : '');
  promptSpan.textContent = auth.getPrompt();

  const cmdSpan = document.createElement('span');
  cmdSpan.textContent = isPassword ? '' : cmd;

  line.appendChild(promptSpan);
  line.appendChild(cmdSpan);
  output.appendChild(line);
}

/**
 * Actualiza el prompt en la fila de entrada.
 */
function updatePrompt() {
  const promptLabel = document.getElementById('prompt-label');
  const cursorBlock = document.getElementById('cursor-block');

  if (auth.isLoggedIn) {
    promptLabel.textContent = auth.getPrompt();
    promptLabel.className = auth.isRoot ? 'prompt root-prompt' : 'prompt';
    cursorBlock.className = auth.isRoot ? 'cursor-block root-cursor' : 'cursor-block';
  } else {
    promptLabel.textContent = 'login: ';
    promptLabel.className = 'prompt';
    cursorBlock.className = 'cursor-block';
  }
}

/**
 * Establece el texto del prompt manualmente (para login, password, etc.)
 */
function setPrompt(text) {
  document.getElementById('prompt-label').textContent = text;
}

/**
 * Activa/desactiva el modo contraseña (oculta el texto del input).
 */
function setPasswordMode(on) {
  const input = document.getElementById('terminal-input');
  appState.isPasswordMode = on;
  if (on) {
    input.type = 'password';
    input.classList.add('password-mode');
  } else {
    input.type = 'text';
    input.classList.remove('password-mode');
  }
}

function setInputEnabled(enabled) {
  document.getElementById('terminal-input').disabled = !enabled;
}

function focusInput() {
  if (!appState.isProcessing) {
    document.getElementById('terminal-input').focus();
  }
}

function scrollToBottom() {
  const output = document.getElementById('terminal-output');
  output.scrollTop = output.scrollHeight;
}

function clearTerminal() {
  document.getElementById('terminal-output').innerHTML = '';
}

function updateWindowTitle() {
  if (auth.isLoggedIn) {
    document.getElementById('window-title').textContent =
      `Terminal — ${auth.getPrompt().replace(/\s*[$#]\s*$/, '')}`;
  }
}

// ─────────────────────────────────────────────────────────
// HISTORIAL DE COMANDOS (↑ ↓)
// ─────────────────────────────────────────────────────────

function addToHistory(cmd) {
  // No duplicar el último comando
  if (appState.history[0] !== cmd) {
    appState.history.unshift(cmd);
    if (appState.history.length > 200) appState.history.pop();
  }
  appState.historyIndex = -1;
}

function navigateHistory(direction) {
  const input = document.getElementById('terminal-input');
  const len = appState.history.length;
  if (len === 0) return;

  if (direction === -1) {
    // Subir (más antiguo)
    if (appState.historyIndex === -1) {
      appState.historyTemp = input.value;
    }
    appState.historyIndex = Math.min(appState.historyIndex + 1, len - 1);
    input.value = appState.history[appState.historyIndex];
  } else {
    // Bajar (más reciente)
    appState.historyIndex = Math.max(appState.historyIndex - 1, -1);
    input.value = appState.historyIndex === -1
      ? appState.historyTemp
      : appState.history[appState.historyIndex];
  }
  // Mover cursor al final
  setTimeout(() => { input.selectionStart = input.selectionEnd = input.value.length; }, 0);
}

// ─────────────────────────────────────────────────────────
// AUTOCOMPLETADO (TAB)
// ─────────────────────────────────────────────────────────

function handleTab() {
  if (!auth.isLoggedIn) return;
  const input = document.getElementById('terminal-input');
  const value = input.value;
  const parts = value.split(' ');
  const lastPart = parts[parts.length - 1];

  if (parts.length === 1) {
    // Autocompletar comando
    const commands = [
      'pwd','ls','cd','mkdir','touch','rm','rmdir','cp','mv','find','cat','head','tail',
      'wc','grep','echo','chmod','chown','stat','ps','top','df','du','free','uname',
      'whoami','id','hostname','uptime','date','env','apt','su','sudo','exit','logout',
      'ping','ifconfig','ip','ssh','curl','wget','tar','zip','unzip','at','crontab',
      'nano','vim','vi','clear','help','man','history','alias','which','tree','net','sleep'
    ];
    const matches = commands.filter(c => c.startsWith(lastPart));
    if (matches.length === 1) {
      input.value = matches[0] + ' ';
    } else if (matches.length > 1) {
      appendLine('', '');
      appendLine(matches.join('  '), 'gray');
      updatePrompt();
    }
  } else {
    // Autocompletar ruta de archivo
    const partial = lastPart;
    const dirPath = partial.includes('/') ? partial.substring(0, partial.lastIndexOf('/') + 1) : '';
    const filePrefix = partial.includes('/') ? partial.substring(partial.lastIndexOf('/') + 1) : partial;

    const baseDir = dirPath || vfs.currentPath;
    const node = vfs.getNode(baseDir);
    if (!node || node.type !== 'dir') return;

    const matches = Object.keys(node.children).filter(name => name.startsWith(filePrefix));
    if (matches.length === 1) {
      const completed = dirPath + matches[0];
      const childNode = node.children[matches[0]];
      parts[parts.length - 1] = completed + (childNode.type === 'dir' ? '/' : '');
      input.value = parts.join(' ');
    } else if (matches.length > 1) {
      appendLine('', '');
      appendLine(matches.join('  '), 'gray');
      updatePrompt();
    }
  }
}

// ─────────────────────────────────────────────────────────
// CTRL+C
// ─────────────────────────────────────────────────────────

function handleCtrlC() {
  const input = document.getElementById('terminal-input');
  const currentVal = input.value;
  echoCommand(currentVal + '^C');
  input.value = '';
  appState.isProcessing = false;
  appState.isPasswordMode = false;
  setPasswordMode(false);
  if (auth.isLoggedIn) updatePrompt();
  else setPrompt('login: ');
  scrollToBottom();
}

// ─────────────────────────────────────────────────────────
// SISTEMA EDUCATIVO
// ─────────────────────────────────────────────────────────

/**
 * Cambia el nivel de ejercicios y los re-renderiza.
 */
function setEduLevel(level, btn) {
  appState.eduLevel = level;
  document.querySelectorAll('.lvl-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  appState.activeExercise = null;
  renderExercises();
}

/**
 * Renderiza la lista de ejercicios del nivel actual.
 */
function renderExercises() {
  const container = document.getElementById('exercise-list');
  const exercises = EXERCISES[appState.eduLevel] || [];
  container.innerHTML = '';

  exercises.forEach(ex => {
    const isCompleted = appState.completedExercises.has(ex.id);
    const isActive = appState.activeExercise?.id === ex.id;

    const card = document.createElement('div');
    card.className = `exercise-card ${isCompleted ? 'completed' : ''} ${isActive ? 'active-exercise' : ''}`;
    card.onclick = () => activateExercise(ex);

    card.innerHTML = `
      <div class="ex-header">
        <span class="ex-title">${isCompleted ? '✅ ' : ''}${ex.title}</span>
        <span class="ex-badge ${isCompleted ? 'done' : ''}">${isCompleted ? 'Hecho' : ex.points + 'pts'}</span>
      </div>
      <div class="ex-desc">${ex.desc}</div>
      <div class="ex-hint">💡 Pista: ${ex.hint}</div>
      ${isCompleted ? '' : `<div class="ex-points">⭐ Vale ${ex.points} puntos</div>`}
    `;

    container.appendChild(card);
  });

  if (exercises.length === 0) {
    container.innerHTML = '<p style="color:#445566;font-size:.8rem;text-align:center;padding:20px;">Sin ejercicios en este nivel.</p>';
  }
}

/**
 * Activa un ejercicio: lo muestra en la terminal y lo marca como activo.
 */
function activateExercise(ex) {
  if (appState.completedExercises.has(ex.id)) return;
  appState.activeExercise = ex;
  renderExercises();

  // Mostrar en la terminal
  if (auth.isLoggedIn) {
    appendLine('', '');
    appendLine('╔══════════════════════════════════════════╗', 'cyan');
    appendLine(`║  🎓 EJERCICIO: ${ex.title.padEnd(26)}║`, 'cyan');
    appendLine('╚══════════════════════════════════════════╝', 'cyan');
    appendLine(ex.desc, 'yellow');
    appendLine(`💡 Pista disponible en el panel educativo`, 'gray');
    appendLine('', '');
    scrollToBottom();
    updatePrompt();
    focusInput();
  }
}

/**
 * Verifica si el comando ejecutado completa el ejercicio activo.
 */
function checkExerciseCompletion(cmd, user) {
  const ex = appState.activeExercise;
  if (!ex || appState.completedExercises.has(ex.id)) return;

  if (ex.check(cmd)) {
    // ¡Completado!
    appState.completedExercises.add(ex.id);
    appState.totalPoints += ex.points;
    appState.activeExercise = null;

    // Log de progreso
    const entry = { text: `✅ "${ex.title}" completado (+${ex.points} pts)`, type: 'success' };
    appState.progressLog.push(entry);

    // Mostrar notificación
    showNotification(`🎉 ¡Ejercicio completado! +${ex.points} puntos`);
    appendLine('', '');
    appendLine(`✅ ¡Correcto! Ejercicio "${ex.title}" completado. +${ex.points} puntos`, 'green');
    appendLine('', '');

    // Actualizar UI
    renderExercises();
    updateProgressStats();
    renderProgressLog();
    saveToStorage();

    scrollToBottom();
    updatePrompt();
  }
}

/**
 * Actualiza las estadísticas del panel de progreso.
 */
function updateProgressStats() {
  const allExercises = [...EXERCISES.basic, ...EXERCISES.intermediate, ...EXERCISES.advanced];
  const done = appState.completedExercises.size;
  const pending = allExercises.length - done;

  document.getElementById('prog-done').textContent = done;
  document.getElementById('prog-pending').textContent = pending;
  document.getElementById('prog-points').textContent = appState.totalPoints;
}

function renderProgressLog() {
  const container = document.getElementById('progress-log');
  if (appState.progressLog.length === 0) {
    container.innerHTML = '<p class="prog-empty">Completá ejercicios para ver tu progreso aquí.</p>';
    return;
  }
  container.innerHTML = appState.progressLog
    .slice().reverse()
    .map(e => `<div class="prog-entry ${e.type}">${e.text}</div>`)
    .join('');
}

/**
 * Cambia de tab en el panel educativo.
 */
function switchEduTab(tabId, btn) {
  document.querySelectorAll('.edu-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.edu-content').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('tab-' + tabId).classList.add('active');

  if (tabId === 'progress') {
    renderProgressLog();
  }
}

/**
 * Muestra/oculta el panel educativo.
 */
function toggleEduPanel() {
  const panel = document.getElementById('edu-panel');
  panel.classList.toggle('open');
}

// ─────────────────────────────────────────────────────────
// NOTIFICACIONES
// ─────────────────────────────────────────────────────────

function showNotification(text) {
  const notif = document.createElement('div');
  notif.className = 'exercise-notification';
  notif.textContent = text;
  document.body.appendChild(notif);
  setTimeout(() => notif.remove(), 3200);
}

// ─────────────────────────────────────────────────────────
// RELOJ E INDICADORES
// ─────────────────────────────────────────────────────────

function updateClock() {
  const clock = document.getElementById('clock');
  const now = new Date();
  clock.textContent = now.toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function updateNetIndicator() {
  const indicator = document.getElementById('net-indicator');
  if (sysState.internet) {
    indicator.textContent = '📶 Red: ON';
    indicator.classList.remove('offline');
    indicator.classList.add('online');
  } else {
    indicator.textContent = '🔴 Red: OFF';
    indicator.classList.remove('online');
    indicator.classList.add('offline');
  }
}

// Sobrescribir _netToggle para actualizar el indicador al ejecutar 'net on/off'
const _originalNetToggle = CommandExecutor._runCommand.bind(CommandExecutor);

// ─────────────────────────────────────────────────────────
// RESET DEL SISTEMA
// ─────────────────────────────────────────────────────────

function resetSystem() {
  if (!confirm('¿Reiniciar el sistema? Se perderá el estado actual de la terminal.')) return;

  // Reset filesystem
  vfs.reset();

  // Reset auth
  auth.session.loggedIn = false;
  auth.session.currentUser = null;
  auth.session.suStack = [];
  auth.loginState.phase = 'username';
  auth.loginState.pendingUser = null;

  // Reset app state (mantener progreso educativo)
  appState.history = [];
  appState.historyIndex = -1;
  appState.isProcessing = false;
  appState.isPasswordMode = false;
  appState.pendingAction = null;
  sysState.internet = true;
  sysState.aptListUpdated = false;
  sysState.installedPackages = new Set(['bash','coreutils','grep','sed','awk','curl','wget']);

  // Limpiar terminal y reiniciar
  clearTerminal();
  setPasswordMode(false);
  updateNetIndicator();

  document.getElementById('window-title').textContent = 'Terminal — alumno@debian';

  bootSequence();

  saveToStorage();
}

// ─────────────────────────────────────────────────────────
// PERSISTENCIA EN LOCALSTORAGE
// ─────────────────────────────────────────────────────────

function saveToStorage() {
  try {
    const data = {
      completedExercises: [...appState.completedExercises],
      totalPoints: appState.totalPoints,
      progressLog: appState.progressLog.slice(-50),  // Guardar últimas 50 entradas
      history: appState.history.slice(0, 50),
      internet: sysState.internet,
      installedPackages: [...sysState.installedPackages]
    };
    localStorage.setItem('debian-sim-state', JSON.stringify(data));
  } catch (e) {
    console.warn('Error guardando en localStorage:', e);
  }
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem('debian-sim-state');
    if (!raw) return;
    const data = JSON.parse(raw);

    if (data.completedExercises) {
      appState.completedExercises = new Set(data.completedExercises);
    }
    if (data.totalPoints) appState.totalPoints = data.totalPoints;
    if (data.progressLog) appState.progressLog = data.progressLog;
    if (data.history) appState.history = data.history;
    if (data.internet !== undefined) sysState.internet = data.internet;
    if (data.installedPackages) {
      sysState.installedPackages = new Set(data.installedPackages);
    }
  } catch (e) {
    console.warn('Error cargando localStorage:', e);
  }
}

// ─────────────────────────────────────────────────────────
// UTILIDADES
// ─────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Inyectar historial real en el comando history
const _originalRunCommand = CommandExecutor._runCommand;
CommandExecutor._history_override = function() {
  return appState.history.map((cmd, i) => ({
    text: `${String(appState.history.length - i).padStart(4)}  ${cmd}`,
    color: 'gray'
  }));
};
