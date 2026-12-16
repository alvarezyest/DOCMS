// English versions of the original site content. db.js copies these into the database once
// (as `i18n.en` overlays); after that, English text is edited on the site itself (edit mode
// with EN selected) or in the admin, not here.
const para = (...p) => p.join('\n\n');

module.exports = {
  // Keyed by block id. Only the fields that differ from Indonesian; array items merge by index.
  blocks: {
    'blk-home-1': {
      greeting: "Hi, I'm",
      summary: 'Focused on designing minimalist software with no unnecessary dependencies, and interfaces that are clean and precise.'
    },
    'blk-home-2': {
      items: [{ label: 'Main Focus' }, { label: 'Tech Stack' }, { label: 'Based in' }]
    },
    'blk-about-1': {
      heading: 'About Me',
      body: "I'm Doni Ramdhani, a Full Stack Programmer who values architectural simplicity and fast execution. I'm used to building systems from the Linux kernel and server layer all the way up to lightweight, responsive user interfaces."
    },
    'blk-about-work': { heading: 'Previously Worked At' },
    'blk-about-2': { heading: 'Skills' },
    'blk-proj-1': {
      heading: 'Selected Projects',
      projects: [
        { desc: 'An interactive English course platform with class management, video modules, and built-in assessments.' },
        { desc: 'A branch service queueing system with customer CRM cards and real-time transaction logging.' },
        { desc: 'Multi-monitor projector management and a minimalist audio player with a light, transparent interface.' },
        { desc: 'A self-contained CMS engine with no external dependencies and a drag-and-drop visual layout editor.' }
      ]
    },
    'blk-blog-1': {
      heading: 'Notes & Technical Writing',
      subtitle: 'Thoughts on lightweight software architecture, Linux, and web development.'
    },
    'blk-contact-1': {
      heading: "Let's Talk",
      desc: 'Open to collaboration on web applications and internal systems, as well as software architecture consulting.'
    }
  },

  profile: {
    bio: 'Building lightweight, fast web, mobile, and desktop applications with a focus on architectural efficiency.'
  },

  seo: {
    metaDescription:
      "Doni Ramdhani's minimalist portfolio. Specialist in full-stack web development, mobile, desktop utilities, and lightweight system architecture."
  },

  // Keyed by post slug
  posts: {
    'cms-nodejs-native-sqlite': {
      title: 'Building a Dependency-Free CMS with Native Node.js & SQLite',
      excerpt: 'Why the built-in node:sqlite and node:http modules are more than enough for a fast, modern web application.',
      content: para(
        'Cutting the dependency on hundreds of third-party packages makes an application more secure, easier to maintain, and gives it an instant cold start. Every package you install is code you have to trust, update, and audit.',
        'Since Node.js 22.5, the node:sqlite module ships built in. Relational database operations run synchronously and quickly in a single file, with no native driver to compile. Combined with node:http for simple routing and node:fs for static files, everything a small CMS needs is already there.',
        'The key is discipline: one table per responsibility, page blocks stored as JSON, and as few API endpoints as possible. The result is an application you can read end to end in an afternoon and run with nothing more than node server.js.'
      )
    },
    'prinsip-desain-minimalis-ui': {
      title: 'Minimalist Design Principles for Productivity App Interfaces',
      excerpt: 'Keeping users focused with generous white space, a clear typographic hierarchy, and floating cards.',
      content: para(
        'A good interface does not make people think hard. Every element on screen needs a reason to be there; if it has none, it only adds cognitive load.',
        'A clean white background with floating cards gives soft visual separation without rigid dividing lines. Subtle shadows and consistent white space are enough to group information.',
        'Typographic hierarchy does the rest: one size for headings, one for body text, one for captions. The accent colour is used sparingly, only for what truly needs attention, so that when it appears, the eye goes straight to it.'
      )
    },
    'pure-function-haskell': {
      title: 'Pure Functions in Haskell: Lessons for Imperative Programmers',
      excerpt: 'What happens when a programming language forces you to separate logic from side effects, and why that turns out to be liberating.',
      content: para(
        'In Haskell, a function of type Int -> Int is guaranteed not to read files, mutate global variables, or depend on the system clock. Given the same input, it always returns the same result. This guarantee is not a team convention; the compiler enforces it.',
        'Side effects still exist, but they show up clearly in the types: functions that interact with the outside world have type IO. Just by reading a signature, you know which parts of a program are pure and easy to test, and which parts touch the real world.',
        'This lesson carries over to any language. Push I/O to the edges of your program and keep the core logic as pure functions that take data and return data. Your code becomes easier to test, easier to understand, and safer to change.'
      )
    },
    'server-linux-minimal-nodejs': {
      title: 'Setting Up a Minimal Linux Server for Node.js Apps',
      excerpt: 'Concise steps to keep a Node.js app running reliably on a VPS: a dedicated user, systemd, and a reverse proxy.',
      content: para(
        'A good server is a boring server: few services running, nothing running as root, and everything explainable in a few lines of configuration.',
        'Start by creating a dedicated user without login access for the application, then run the app as a systemd service. With Restart=on-failure, a crashed process comes back on its own, and journalctl keeps the logs without any extra tooling.',
        'Finally, put a reverse proxy such as Nginx or Caddy in front of the app to handle HTTPS and compression. The Node.js app only needs to listen on localhost, while the firewall opens just ports 22, 80, and 443.'
      )
    }
  }
};
