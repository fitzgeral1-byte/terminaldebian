/**
 * auth.js
 * ═══════════════════════════════════════════════════════════
 * Sistema de autenticación simulado tipo Linux PAM.
 * Maneja: login, su, sudo, sesiones de usuario.
 * ═══════════════════════════════════════════════════════════
 */

class AuthSystem {

  constructor() {
    /**
     * Base de datos de usuarios del sistema.
     * Equivalente a /etc/passwd + /etc/shadow
     */
    this.users = {
      alumno: {
        uid: 1000,
        gid: 1000,
        password: '1234',
        home: '/home/alumno',
        shell: '/bin/bash',
        groups: ['alumno', 'sudo'],    // alumno está en grupo sudo
        sudoPermissions: 'ALL',        // puede usar sudo
        displayName: 'alumno'
      },
      root: {
        uid: 0,
        gid: 0,
        password: 'root',
        home: '/root',
        shell: '/bin/bash',
        groups: ['root'],
        sudoPermissions: 'ALL',
        displayName: 'root'
      }
    };

    // Estado de la sesión actual
    this.session = {
      loggedIn: false,
      currentUser: null,
      originalUser: null,    // Para recordar quién hizo su
      suStack: [],           // Pila de cambios de usuario (para exit)
      sudoTimestamp: null,   // Momento del último sudo exitoso (timeout)
      loginAttempts: 0,
      maxAttempts: 3
    };

    // Fases del login (para el flujo login → password)
    this.loginState = {
      phase: 'username',    // 'username' | 'password' | 'su_password' | 'sudo_password' | 'logged_in'
      pendingUser: null,    // Usuario que intenta ingresar
      pendingSuUser: null,  // Usuario destino en su
      pendingSudoCommand: null // Comando pendiente de sudo
    };
  }

  // ───────────────────────────────────────────────────────
  // FLUJO DE LOGIN INICIAL
  // ───────────────────────────────────────────────────────

  /**
   * Inicia el proceso de login: solicita username
   */
  startLogin() {
    this.loginState.phase = 'username';
    this.loginState.pendingUser = null;
    this.session.loginAttempts = 0;
    return { prompt: 'login: ', passwordMode: false };
  }

  /**
   * Procesa la entrada según la fase actual del login.
   * Retorna { ok, next, error, loggedInAs }
   */
  processLoginInput(input) {
    const phase = this.loginState.phase;

    if (phase === 'username') {
      // El usuario ingresó su nombre
      if (!input.trim()) {
        return { ok: false, next: 'username', prompt: 'login: ', echo: false };
      }
      const username = input.trim().toLowerCase();
      if (!this.users[username]) {
        // Simular delay de seguridad aunque el usuario no exista
        this.loginState.phase = 'password';
        this.loginState.pendingUser = username;
        return { ok: false, next: 'password', prompt: 'Password: ', passwordMode: true };
      }
      this.loginState.pendingUser = username;
      this.loginState.phase = 'password';
      return { ok: false, next: 'password', prompt: 'Password: ', passwordMode: true };

    } else if (phase === 'password') {
      const username = this.loginState.pendingUser;
      const user = this.users[username];

      if (!user || user.password !== input) {
        this.session.loginAttempts++;
        if (this.session.loginAttempts >= this.session.maxAttempts) {
          this.loginState.phase = 'username';
          this.loginState.pendingUser = null;
          this.session.loginAttempts = 0;
          return { ok: false, error: 'Login incorrect\n\nDemasiados intentos. Intenta de nuevo.', next: 'username', prompt: 'login: ' };
        }
        this.loginState.phase = 'username';
        this.loginState.pendingUser = null;
        return { ok: false, error: 'Login incorrect', next: 'username', prompt: 'login: ', passwordMode: false };
      }

      // LOGIN EXITOSO
      this.session.loggedIn = true;
      this.session.currentUser = username;
      this.session.originalUser = username;
      this.session.loginAttempts = 0;
      this.loginState.phase = 'logged_in';
      vfs.currentPath = user.home;

      return {
        ok: true,
        loggedInAs: username,
        welcomeMessage: this._getWelcomeMessage(username)
      };
    }

    return { ok: false, error: 'Estado de login inesperado' };
  }

  // ───────────────────────────────────────────────────────
  // COMANDO su (switch user)
  // ───────────────────────────────────────────────────────

  /**
   * Inicia el proceso de cambio de usuario con `su`
   */
  initSu(targetUser = 'root') {
    if (!this.users[targetUser]) {
      return { ok: false, error: `su: user ${targetUser} does not exist` };
    }
    // Si ya somos root, no pedimos password para ningún usuario
    if (this.session.currentUser === 'root') {
      return this._doSu(targetUser);
    }
    // Si el target es el mismo usuario, no pedimos password
    if (this.session.currentUser === targetUser) {
      return this._doSu(targetUser);
    }
    // Pedir password del usuario destino
    this.loginState.pendingSuUser = targetUser;
    this.loginState.phase = 'su_password';
    return { ok: false, needPassword: true, prompt: `Password: `, passwordMode: true };
  }

  processSuPassword(input) {
    const targetUser = this.loginState.pendingSuUser;
    const user = this.users[targetUser];

    if (!user || user.password !== input) {
      this.loginState.phase = 'logged_in';
      this.loginState.pendingSuUser = null;
      return { ok: false, error: 'su: Authentication failure' };
    }

    this.loginState.phase = 'logged_in';
    this.loginState.pendingSuUser = null;
    return this._doSu(targetUser);
  }

  _doSu(targetUser) {
    // Guardar usuario actual en la pila
    this.session.suStack.push({
      user: this.session.currentUser,
      path: vfs.currentPath
    });
    this.session.currentUser = targetUser;
    vfs.currentPath = this.users[targetUser].home;
    return { ok: true, newUser: targetUser };
  }

  /**
   * exit/logout: volver al usuario anterior en la pila de su
   */
  exitUser() {
    if (this.session.suStack.length > 0) {
      const prev = this.session.suStack.pop();
      this.session.currentUser = prev.user;
      vfs.currentPath = prev.path;
      return { ok: true, newUser: prev.user, exited: true };
    }
    // No hay más usuarios en la pila: logout
    this.session.loggedIn = false;
    this.session.currentUser = null;
    return { ok: true, logout: true };
  }

  // ───────────────────────────────────────────────────────
  // COMANDO sudo
  // ───────────────────────────────────────────────────────

  /**
   * Verifica si el usuario puede ejecutar sudo y lo procesa.
   * Si ya tiene timestamp válido (5 min), no pide password.
   */
  initSudo(command) {
    const user = this.users[this.session.currentUser];
    if (!user) return { ok: false, error: 'sudo: no session' };

    // Verificar si el usuario está en sudoers
    if (!user.groups.includes('sudo') && user.sudoPermissions !== 'ALL') {
      return {
        ok: false,
        error: `[sudo] ${this.session.currentUser} is not in the sudoers file. This incident will be reported.`
      };
    }

    // Ya somos root, no necesitamos sudo
    if (this.session.currentUser === 'root') {
      return { ok: true, executeAs: 'root', command, noPassword: true };
    }

    // Verificar timestamp (sudo recuerda credenciales por 5 minutos)
    const now = Date.now();
    const SUDO_TIMEOUT = 5 * 60 * 1000; // 5 minutos
    if (this.session.sudoTimestamp && (now - this.session.sudoTimestamp) < SUDO_TIMEOUT) {
      return { ok: true, executeAs: 'root', command, noPassword: true };
    }

    // Pedir password del usuario actual
    this.loginState.pendingSudoCommand = command;
    this.loginState.phase = 'sudo_password';
    return {
      ok: false,
      needPassword: true,
      prompt: `[sudo] password for ${this.session.currentUser}: `,
      passwordMode: true
    };
  }

  processSudoPassword(input) {
    const user = this.users[this.session.currentUser];
    const command = this.loginState.pendingSudoCommand;

    if (!user || user.password !== input) {
      this.loginState.phase = 'logged_in';
      this.loginState.pendingSudoCommand = null;
      return { ok: false, error: `sudo: 1 incorrect password attempt` };
    }

    this.session.sudoTimestamp = Date.now();
    this.loginState.phase = 'logged_in';
    this.loginState.pendingSudoCommand = null;
    return { ok: true, executeAs: 'root', command };
  }

  // ───────────────────────────────────────────────────────
  // UTILIDADES
  // ───────────────────────────────────────────────────────

  get currentUser() { return this.session.currentUser; }
  get isRoot() { return this.session.currentUser === 'root'; }
  get isLoggedIn() { return this.session.loggedIn; }

  /** Genera el prompt de bash dinámico */
  getPrompt() {
    if (!this.session.loggedIn) return 'login: ';
    const user = this.session.currentUser;
    const pathDisplay = vfs.formatPathForPrompt(vfs.currentPath, user);
    const symbol = user === 'root' ? '#' : '$';
    return `${user}@debian:${pathDisplay}${symbol} `;
  }

  /** Determina si estamos en una fase que espera password */
  isPasswordPhase() {
    return ['password', 'su_password', 'sudo_password'].includes(this.loginState.phase);
  }

  /** Mensaje de bienvenida al hacer login */
  _getWelcomeMessage(username) {
    const now = new Date().toLocaleDateString('es-UY', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });
    if (username === 'root') {
      return [
        '',
        'Linux debian 6.1.0-debian #1 SMP Debian 6.1.0',
        '',
        'root@debian:~#  ⚠  Has iniciado sesión como root',
        `Último acceso: ${now}`,
        ''
      ].join('\n');
    }
    return [
      '',
      'Linux debian 6.1.0-debian #1 SMP Debian 6.1.0',
      `Debian GNU/Linux 12 (bookworm) — ${now}`,
      '',
      '  Documentación: https://www.debian.org/doc/',
      '  Sistema de ejercicios: Hacé clic en 🎓 Ejercicios',
      '',
      'Escribí "help" para ver los comandos disponibles.',
      ''
    ].join('\n');
  }
}

// Instancia global
const auth = new AuthSystem();
