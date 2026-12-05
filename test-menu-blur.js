/* Regresión del menú burger: el overlay conserva el blur y la apertura circular,
   se rasteriza en un layer propio, bloquea el scroll raíz y pausa/reanuda el
   vídeo del hero únicamente mientras está cubierto. */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname;
const estilos = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

/* Sin los comentarios de CSS: dentro de la hoja se explica el porqué de
   cada ajuste y esas palabras no son declaraciones. */
function sinComentarios(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/* Devuelve el cuerpo de la primera regla con ese selector, contando llaves
   para no cortar el bloque por la mitad. */
function regla(selector, css = estilos) {
    const patron = new RegExp(
        `(^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`, 'm');
    const m = patron.exec(css);
    assert.ok(m, `no aparece la regla ${selector} en styles.css`);
    const abre = css.indexOf('{', m.index);
    let nivel = 0;
    for (let j = abre; j < css.length; j++) {
        if (css[j] === '{') nivel++;
        else if (css[j] === '}') {
            nivel--;
            if (nivel === 0) return sinComentarios(css.slice(abre + 1, j));
        }
    }
    assert.fail(`la regla ${selector} no cierra`);
}

/* Todos los bloques de un mismo selector (el menú reparte el selector ES/EN
   en dos reglas). */
function reglas(selector, css = estilos) {
    const patron = new RegExp(
        `(^|\\})\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{`, 'gm');
    const salida = [];
    let m;
    while ((m = patron.exec(css)) !== null) {
        const abre = css.indexOf('{', m.index);
        let nivel = 0;
        for (let j = abre; j < css.length; j++) {
            if (css[j] === '{') nivel++;
            else if (css[j] === '}') {
                nivel--;
                if (nivel === 0) { salida.push(sinComentarios(css.slice(abre + 1, j))); break; }
            }
        }
    }
    assert.ok(salida.length, `no aparece la regla ${selector} en styles.css`);
    return salida;
}

/* Los segundos de un valor CSS con unidades s. */
function segundos(valor) {
    const m = /([0-9]*\.?[0-9]+)s/.exec(valor);
    return m ? Number(m[1]) : 0;
}

/* Los HTML del repo que enlazan styles.css (los symlinks de es/ apuntan al
   mismo archivo, así que sólo se recorre la raíz y la carpeta es/). */
function paginasConStyles() {
    const salida = [];
    const recorrer = (dir) => {
        for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entrada.name === 'node_modules' || entrada.name === '.git') continue;
            const completa = path.join(dir, entrada.name);
            if (entrada.isDirectory()) recorrer(completa);
            else if (entrada.name.endsWith('.html')) salida.push(completa);
        }
    };
    recorrer(root);
    return salida.filter((f) => /styles\.css\?v=\d+/.test(fs.readFileSync(f, 'utf8')));
}

test('el velo llega difuminado desde el primer frame y no anima el desenfoque', () => {
    const cerrada = regla('.menu-overlay');
    assert.match(cerrada, /backdrop-filter:\s*none/,
        'cerrado no hay filtro activo: un backdrop-filter —aunque sea blur(0)— ' +
        'crea un backdrop root que se composita con el menú oculto');
    assert.match(cerrada, /-webkit-backdrop-filter:\s*none/, 'y tampoco en Safari');
    const abierta = regla('body.menu-open .menu-overlay');
    assert.match(abierta, /backdrop-filter:\s*blur\(14px\)/,
        'con el menú abierto la plancha se difumina');
    assert.match(abierta, /-webkit-backdrop-filter:\s*blur\(14px\)/,
        'y también en Safari');
    // Y el radio NO se anima: remuestrear el fondo de toda la ventana en cada
    // frame, a la vez que el clip-path se recorta, es lo que hacía saltar los
    // seis apartados al abrir en móvil.
    assert.doesNotMatch(cerrada, /backdrop-filter\s+[0-9]*\.?[0-9]+s/,
        'el desenfoque no puede estar en la lista de transiciones de la plancha');
    assert.doesNotMatch(abierta, /backdrop-filter\s+[0-9]*\.?[0-9]+s/,
        'ni en la del estado abierto');
});

test('el desenfoque está puesto antes de que entre el primer enlace', () => {
    // Antes se garantizaba con una rampa de 0,12 s; ahora el blur viene fijo
    // desde el frame 0, así que basta con que el primer enlace siga entrando a
    // los 0,15 s (ningún enlace puede adelantarse al desenfoque).
    const retraso = segundos(
        /transition-delay:\s*([0-9]*\.?[0-9]+s)/
            .exec(regla('body.menu-open .menu-links a:nth-child(1)'))[1]);
    assert.equal(retraso, 0.15, 'el primer enlace entra a los 0,15 s');
    assert.match(regla('body.menu-open .menu-overlay'), /backdrop-filter:\s*blur\(14px\)/,
        'y el velo ya está difuminado desde el primer frame de la apertura');
    // La transición de la plancha sigue siendo solo la apertura circular.
    const transicion = /transition:\s*([^;]+);/.exec(regla('.menu-overlay'))[1];
    assert.match(transicion, /^clip-path 0\.8s var\(--ease-out\)/);
    // Y el propio difuminado no puede retrasarse.
    assert.doesNotMatch(regla('.menu-overlay'), /transition-delay/);
});

test('el velo se recoge de golpe, sin repliegue circular', () => {
    // 19/10/2026: se probó a retrasar `visibility` los 0,8 s del clip-path para
    // que el cierre copiara la apertura en círculo. No gustó el gesto y se
    // descartó. Se fija aquí para que nadie lo "arregle" otra vez.
    const cerrada = /transition:\s*([^;]+);/.exec(regla('.menu-overlay'))[1];
    assert.doesNotMatch(cerrada, /visibility/,
        'la plancha no puede transicionar su visibility al cerrarse');
    assert.doesNotMatch(cerrada, /[0-9]*\.?[0-9]+s\s+[0-9]*\.?[0-9]+s/,
        'y tampoco llevar ningún retardo dentro del shorthand');
    assert.match(regla('.menu-overlay'), /visibility:\s*hidden/);
    assert.match(regla('body.menu-open .menu-overlay'), /visibility:\s*visible/);
    // El estado abierto no declara transición propia: hereda la única que hay.
    assert.doesNotMatch(regla('body.menu-open .menu-overlay'), /transition/);
    // Con `visibility: hidden` la capa ya no intercepta toques al cerrarse.
    assert.doesNotMatch(regla('.menu-overlay'), /pointer-events/);
    assert.doesNotMatch(regla('body.menu-open .menu-overlay'), /pointer-events/);
    // Y cerrado no queda ningún filtro vivo detrás de la capa oculta.
    assert.match(regla('.menu-overlay'), /backdrop-filter:\s*none/);
});

test('la apertura circular de clip-path se conserva en 0,8 s', () => {
    const cerrada = regla('.menu-overlay');
    assert.match(cerrada, /clip-path:\s*circle\(0% at calc\(100% - 3rem\) 2\.5rem\)/);
    assert.match(/transition:\s*([^;]+);/.exec(cerrada)[1], /clip-path\s+0\.8s/);
    assert.match(regla('body.menu-open .menu-overlay'),
        /clip-path:\s*circle\(150% at calc\(100% - 3rem\) 2\.5rem\)/);
});

test('el vídeo del hero no tiene zoom CSS y se pausa mientras el menú lo tapa', () => {
    const video = regla('.hero-video');
    assert.match(video, /opacity:\s*0\.58/);
    assert.match(video, /object-fit:\s*cover/);
    assert.doesNotMatch(video, /(?:animation|transform)\s*:/);
    const js = fs.readFileSync(path.join(root, 'script.js'), 'utf8');
    assert.match(js, /resumeHeroVideo = !heroVideo\.paused/);
    assert.match(js, /if \(resumeHeroVideo\) heroVideo\.pause\(\)/);
    assert.match(js, /heroVideo\.play\(\)\.catch/);
    for (const page of ['index.html', 'es/index.html']) {
        const html = fs.readFileSync(path.join(root, page), 'utf8');
        assert.match(html, /<video class="hero-video" autoplay muted loop playsinline/,
            `${page} sigue con su vídeo`);
    }
});

test('el overlay permanece en su propio compositor layer y el scroll raíz se bloquea', () => {
    assert.match(regla('.menu-overlay'), /transform:\s*translateZ\(0\)/);
    assert.match(regla('html:has(body.menu-open)'), /overflow:\s*hidden/);
    assert.match(regla('html:has(.menu-overlay)'), /scrollbar-gutter:\s*stable/);
});

test('el terminal del hero no se toca', () => {
    const caret = regla('.log-caret');
    assert.match(caret, /animation:\s*logCaret 1\.1s steps\(1, end\) infinite/);
    assert.match(estilos, /body\.menu-open \.log-caret\s*\{\s*animation-play-state:\s*paused;\s*\}/,
        'el cursor del terminal se sigue parando con el menú abierto');
});

test('los triángulos verdes y su halo triangular conservan la cascada del menú', () => {
    const pulse = regla('.pulse');
    assert.match(pulse, /width:\s*8px/);
    assert.match(pulse, /height:\s*8px/);
    assert.match(pulse, /isolation:\s*isolate/);
    assert.doesNotMatch(pulse, /border-radius|box-shadow/,
        'ni el indicador ni su halo dependen de una forma circular');

    assert.match(estilos,
        /\.pulse::before,\s*\.pulse::after\s*\{[^}]*width:\s*6\.93px;[^}]*height:\s*6px;[^}]*clip-path:\s*polygon\(50% 0,\s*100% 100%,\s*0 100%\)/s,
        'el indicador y el halo comparten la misma silueta equilátera');
    const triangle = regla('.pulse::before');
    assert.match(triangle, /z-index:\s*1/);
    assert.match(triangle, /background:\s*var\(--lime\)/);

    const haloRule = /}\s*\.pulse::after\s*\{([^}]+)\}/.exec(estilos);
    assert.ok(haloRule, 'existe una capa animada independiente para el halo');
    const halo = haloRule[1];
    assert.match(halo, /opacity:\s*0\.6/);
    assert.match(halo, /transform-origin:\s*50% 66\.6667%/);
    assert.match(halo, /animation:\s*pulse 2s infinite/);
    assert.match(estilos, /70% \{ opacity: 0; transform: translateX\(-50%\) scale\(3\.5\); \}/,
        'el halo triangular se expande y se desvanece como el anterior');
    assert.match(estilos,
        /\.kicker \.pulse,\s*\.legacy-hero__label \.pulse\s*\{\s*transform:\s*translateY\(2px\);\s*\}/,
        'los triángulos junto al texto quedan 2px por debajo de su posición original');

    const enMenu = regla('.menu-links a .pulse');
    assert.match(enMenu, /display:\s*inline-block/);
    assert.match(enMenu, /margin-right:\s*0\.45em/);
    assert.match(enMenu, /transform:\s*translateY\(-0\.08em\)/,
        'el triángulo del menú burger conserva su posición original');
    for (const [n, delay] of [[2, '0.33'], [3, '0.66'], [4, '1'], [5, '1.33'], [6, '1.66'], [7, '1.99']]) {
        assert.match(estilos,
            new RegExp(`\\.menu-links a:nth-child\\(${n}\\) \\.pulse::after \\{ animation-delay: ${delay}s; \\}`),
            `el halo triangular ${n} sigue con su retardo`);
    }
    // Con el menú cerrado los siete halos NO corren: al desplegar cada uno
    // arranca desde cero, sin aparecer a mitad de una expansión invisible.
    const haloEnMenu = regla('.menu-links a .pulse::after');
    assert.match(haloEnMenu, /animation-name:\s*none/, 'quietos mientras el menú está oculto');
    const haloAlAbrir = regla('body.menu-open .menu-links a .pulse::after');
    assert.match(haloAlAbrir, /animation-name:\s*pulse/, 'la onda arranca con la apertura');
    // `animation-name`, no el shorthand: se conservan duración y retardo.
    assert.doesNotMatch(haloEnMenu, /animation:\s*/);
    assert.doesNotMatch(haloAlAbrir, /animation:\s*/);
});

test('con «reducir movimiento» el menú entra entero, sin saltos escalonados', () => {
    const bloque = /@media \(prefers-reduced-motion: reduce\) \{\s*(\*, \*::before, \*::after \{[\s\S]*?\})/
        .exec(sinComentarios(estilos));
    assert.ok(bloque, 'sigue habiendo un bloque universal de movimiento reducido');
    const universal = bloque[1];
    for (const propiedad of ['animation-duration', 'transition-duration',
        'animation-delay', 'transition-delay']) {
        assert.match(universal, new RegExp(`${propiedad}:\\s*[^;]+ !important`),
            `${propiedad} tiene que quedar anulado: si solo se corta la duración, ` +
            `los retardos de 0,15–0,64 s del menú siguen vivos y los apartados ` +
            `entran uno cada 70 ms, de golpe`);
    }
});

test('el selector ES/EN del menú no se toca', () => {
    const lang = reglas('.menu-lang').join('\n');
    assert.match(lang, /opacity:\s*0/);
    assert.match(lang, /transform:\s*translateY\(40px\)/);
    assert.match(lang, /padding-top:\s*1\.5rem/);
    assert.match(lang, /border-top:\s*1px solid var\(--line\)/);
    assert.match(lang, /max-width:\s*16rem/);
    assert.match(estilos, /\.menu-lang \.lang-switch \{ font-size: 0\.95rem; \}/);
    const abierto = regla('body.menu-open .menu-lang');
    assert.match(abierto, /opacity:\s*1/);
    // 0,57 → 0,64 s (03/12/2026): Contact ocupa el escalón de 0,57 s.
    assert.match(abierto, /transition-delay:\s*0\.64s/);
});

test('la animación del contenido del menú no se toca', () => {
    const enlace = regla('.menu-links a');
    assert.match(enlace, /opacity:\s*0/);
    assert.match(enlace, /transform:\s*translateY\(40px\)/);
    assert.match(enlace,
        /transition:\s*opacity 0\.6s var\(--ease-out\), transform 0\.6s var\(--ease-out\), color 0\.3s/);
    const abierto = regla('body.menu-open .menu-links a');
    assert.match(abierto, /opacity:\s*1/);
    assert.match(abierto, /transform:\s*translateY\(0\)/);
    for (const [n, delay] of [[1, '0.15'], [2, '0.22'], [3, '0.29'], [4, '0.36'], [5, '0.43'], [6, '0.5'], [7, '0.57']]) {
        assert.match(estilos,
            new RegExp(`body\\.menu-open \\.menu-links a:nth-child\\(${n}\\) \\{ transition-delay: ${delay}s; \\}`),
            `el enlace ${n} sigue con su retardo`);
    }
    // El séptimo apartado (Contact) tiene que entrar después del sexto y antes
    // del selector ES/EN: sin nth-child(7) heredaba 0 s y salía el primero.
    const retrasos = [];
    for (let n = 1; n <= 7; n++) {
        retrasos.push(segundos(
            /transition-delay:\s*([0-9]*\.?[0-9]+s)/
                .exec(regla(`body.menu-open .menu-links a:nth-child(${n})`))[1]));
    }
    for (let n = 1; n < 7; n++) {
        assert.ok(retrasos[n] > retrasos[n - 1],
            `el enlace ${n + 1} entra después del ${n}: la cascada es de arriba abajo`);
    }
    const langRetraso = segundos(
        /transition-delay:\s*([0-9]*\.?[0-9]+s)/.exec(regla('body.menu-open .menu-lang'))[1]);
    assert.ok(langRetraso > retrasos[6],
        'ES/EN entra después de Contact, el último enlace');
});

test('las páginas EN/ES piden styles.css con la versión de caché nueva', () => {
    for (const page of ['index.html', 'es/index.html']) {
        const html = fs.readFileSync(path.join(root, page), 'utf8');
        assert.match(html, /styles\.css\?v=240-terminal-reveal"/, `${page} debe pedir el CSS de la portada`);
        assert.doesNotMatch(html, /styles\.css\?v=236/, `${page} no puede quedarse en la versión vieja`);
    }
    // EN y ES comparten la misma hoja (es/styles.css es un symlink).
    assert.equal(fs.realpathSync(path.join(root, 'es/styles.css')),
        fs.realpathSync(path.join(root, 'styles.css')));
});

test('ninguna página se queda atrás con la versión de caché', () => {
    const paginas = paginasConStyles();
    assert.ok(paginas.length >= 20, 'se han recorrido las páginas del repo');
    for (const pagina of paginas) {
        const html = fs.readFileSync(pagina, 'utf8');
        const local = path.relative(root, pagina);
        const esperado = /^(?:es\/)?index\.html$/.test(local) ? '240-terminal-reveal' : '237';
        assert.equal(html.match(/styles\.css\?v=([^"]+)"/)?.[1], esperado,
            `${local} pide la versión correspondiente de styles.css`);
    }
});

test('la marquesina del hero se pausa únicamente mientras el menú está abierto', () => {
    assert.match(regla('body.menu-open .hero-marquee .marquee-track'),
        /animation-play-state:\s*paused/);
    assert.match(regla('.marquee-track'), /animation:\s*marquee 28s linear infinite/);
});
