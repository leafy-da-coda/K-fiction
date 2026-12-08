import { Link, useLocation } from "wouter";
import { BookOpen, Bookmark, Compass, Feather, LogOut, Menu, Plus, Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/_core/hooks/useAuth";

export function SiteShell({ children, search, onSearch }: { children: ReactNode; search?: string; onSearch?: (value: string) => void }) {
  const auth = useAuth();
  const [path, navigate] = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const doLogin = () => navigate("/account");
  const nav = [
    { label: "Discover", href: "/", icon: Compass },
    { label: "My library", href: "/library", icon: Bookmark },
    { label: "My writing", href: "/write", icon: Feather },
  ];
  return <div className="app-frame">
    <header className="topbar">
      <button className="icon-button mobile-menu" aria-label="Open menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={21}/> : <Menu size={21}/>}</button>
      <Link href="/" className="brand"><span className="brand-mark"><BookOpen size={19}/><i/></span><span>K-fics<span className="brand-period">.</span></span></Link>
      <div className="top-search-wrap">
        <Search size={17}/><input value={search ?? ""} onChange={e => onSearch?.(e.target.value)} placeholder="Find your next story" aria-label="Search stories" onKeyDown={e => { if (e.key === "Enter") navigate("/?q=" + encodeURIComponent((e.target as HTMLInputElement).value)); }}/>
        <kbd>⌘ K</kbd>
      </div>
      <div className="top-actions">
        {auth.isAuthenticated ? <><Link href="/write" className="button button-dark top-write"><Plus size={16}/> Write</Link><div className="user-chip"><span className="avatar">{(auth.user?.name || "R").slice(0,1).toUpperCase()}</span><span className="user-label">{auth.user?.name || "Reader"}</span><button className="icon-button logout" aria-label="Sign out" title="Sign out" onClick={() => void auth.logout().catch(error => console.error("Sign-out failed", error))}><LogOut size={16}/></button></div></> : <><button className="button button-quiet sign-in" onClick={doLogin}>Sign in</button><button className="button button-dark" onClick={doLogin}>Join K-fics <span>↗</span></button></>}
      </div>
    </header>
    {menuOpen && <button aria-label="Close menu" className="menu-scrim" onClick={() => setMenuOpen(false)}/>}
    <div className="body-layout">
      <aside className={`side-rail ${menuOpen ? "open" : ""}`}>
        <div className="rail-heading">YOUR SPACE</div>
        <nav className="rail-nav">
          {nav.map(({label,href,icon:Icon}) => <Link key={href} href={href} className={`rail-link ${path === href ? "active" : ""}`} onClick={() => setMenuOpen(false)}><Icon size={18}/><span>{label}</span>{href === "/write" && <span className="rail-plus"><Plus size={14}/></span>}</Link>)}
        </nav>
        <div className="rail-rule"/>
        <div className="rail-note"><span className="rail-note-icon"><Feather size={17}/></span><strong>A story starts here.</strong><p>K-fics is a fresh page. Make it yours.</p><Link href="/write" className="text-link">Start writing <span>→</span></Link></div>
        <div className="rail-bottom"><span className="status-dot"/> A community in the making</div>
      </aside>
      <main className="main-area">{children}</main>
    </div>
    <nav className="mobile-tabs" aria-label="Main navigation">{nav.map(({label,href,icon:Icon})=><Link key={href} href={href} className={path===href?"selected":""}><Icon size={19}/><span>{label === "My library" ? "Library" : label === "My writing" ? "Write" : label}</span></Link>)}</nav>
    <footer className="site-footer"><span>Made for readers who always say “one more chapter.”</span><span>K-fics · A fresh page for every story</span></footer>
  </div>;
}

export function StoryCover({ title, styleName = "coral", small = false }: { title: string; styleName?: string; small?: boolean }) {
  const initial = title.trim().slice(0, 1).toUpperCase() || "K";
  return <div className={`story-cover cover-${styleName} ${small ? "cover-small" : ""}`} aria-label={`Cover for ${title}`}>
    <span className="cover-ornament">✳</span><span className="cover-letter">{initial}</span><span className="cover-baseline">K—FICS · ORIGINAL STORY</span>
  </div>;
}

export function StoryCard({ story }: { story: { id: number; title: string; summary: string; genre: string; coverStyle: string; authorName?: string | null } }) {
  return <Link href={`/story/${story.id}`} className="story-card">
    <StoryCover title={story.title} styleName={story.coverStyle}/>
    <div className="story-card-copy"><span className="eyebrow">{story.genre}</span><h3>{story.title}</h3><p>{story.summary || "A new story from the K-fics community."}</p><div className="story-meta"><span>by {story.authorName || "K-fics author"}</span><span>Read story <span aria-hidden="true">↗</span></span></div></div>
  </Link>;
}
