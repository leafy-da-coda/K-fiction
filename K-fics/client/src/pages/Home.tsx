import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowDownRight, ArrowRight, BookOpen, Feather, Search, Sparkles } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { SiteShell, StoryCard } from "@/components/SiteShell";
import { useAuth } from "@/_core/hooks/useAuth";
import { listStories } from "@/lib/kfics-data";

const genres = ["All stories", "Fantasy", "Romance", "Fan fiction", "Mystery", "Sci-fi", "Poetry", "Other"];

export default function Home() {
  const [search, setSearch] = useState("");
  const [genre, setGenre] = useState("All stories");
  const auth = useAuth();
  const [, navigate] = useLocation();
  const [params] = useState(() => new URLSearchParams(window.location.search));
  useEffect(() => { const q = params.get("q"); if (q) setSearch(q); }, [params]);
  useEffect(() => {
    if (!auth.isAuthenticated) return;
    try {
      const target = sessionStorage.getItem("kfics-after-login");
      if (target) { sessionStorage.removeItem("kfics-after-login"); navigate(target); }
    } catch { /* storage can be unavailable */ }
  }, [auth.isAuthenticated, navigate]);
  const stories = useQuery({ queryKey: ["stories", search, genre], queryFn: () => listStories({ search: search || undefined, genre }), staleTime: 20_000 });
  const signInToWrite = () => {
    try { sessionStorage.setItem("kfics-after-login", "/write"); } catch { /* optional */ }
    navigate("/account");
  };
  const isEmpty = !stories.isLoading && (stories.data?.length ?? 0) === 0;
  return <SiteShell search={search} onSearch={setSearch}>
    <section className="welcome-strip"><span className="welcome-kicker"><Sparkles size={14}/> THE FIRST PAGE IS YOURS</span><span className="welcome-count">A new home for stories & storytellers</span></section>
    <section className="hero-panel">
      <div className="hero-left"><span className="hero-label"><span className="hero-label-dot"/> A LITTLE SPACE FOR BIG IMAGINATIONS</span>
        <h1>Every great story<br/>starts with <em>someone.</em></h1>
        <p>K-fics is a fresh page for readers and writers. Find your corner, share what you love, and make the first story here your own.</p>
        <div className="hero-buttons"><Link href="/write" className="button button-coral"><Feather size={17}/> Write your first story <ArrowRight size={16}/></Link><a className="hero-scroll" href="#discover">Take a look <ArrowDownRight size={16}/></a></div>
        <div className="hero-signoff"><span className="hero-avatars"><i>K</i><i>✦</i><i>…</i></span><span>Readers & writers welcome from page one</span></div>
      </div>
      <div className="hero-art" aria-hidden="true"><div className="art-sun"/><div className="art-book art-book-back"/><div className="art-book art-book-mid"/><div className="art-book art-book-front"><span>YOUR<br/>STORY<br/><b>HERE</b></span><i>✳</i></div><div className="art-star star-one">✳</div><div className="art-star star-two">✧</div><div className="art-caption">No stories yet. That's the exciting part.</div></div>
    </section>
    <section className="value-row"><div><span className="value-number">01</span><span><strong>Read what moves you</strong><small>Discover stories shared by the community.</small></span></div><div><span className="value-number">02</span><span><strong>Write without a fuss</strong><small>Draft, add chapters, and publish when ready.</small></span></div><div><span className="value-number">03</span><span><strong>Keep your place</strong><small>Save stories and pick up where you left off.</small></span></div></section>
    <section className="discovery" id="discover"><div className="section-heading"><div><span className="section-kicker">THE SHELVES ARE YOURS</span><h2>Find your next <em>favourite.</em></h2><p>Stories from K-fics writers will show up here.</p></div><span className="fresh-badge"><span/> A fresh start</span></div>
      <div className="browse-controls"><div className="genre-list" role="tablist" aria-label="Filter stories by genre">{genres.map(item=><button key={item} role="tab" aria-selected={genre===item} className={`genre-chip ${genre===item?"selected":""}`} onClick={()=>setGenre(item)}>{item}</button>)}</div><label className="browse-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search titles, genres…"/></label></div>
      {stories.isLoading ? <div className="loading-line">Looking for stories…</div> : stories.error ? <div className="empty-shelf"><BookOpen size={28}/><h3>We couldn't load the shelves</h3><p>{stories.error.message}</p><button className="button button-outline" onClick={()=>stories.refetch()}>Try again</button></div> : isEmpty ? <div className="empty-shelf"><div className="empty-shelf-mark"><BookOpen size={25}/></div><span className="section-kicker">A CLEAN SLATE</span><h3>{search ? "No matches just yet." : "The first story is waiting to be written."}</h3><p>{search ? "Try another title, author, or genre." : "There are no books or fan-fics here yet. This space starts empty on purpose—publish a story and it'll appear on the shelf."}</p><button className="button button-dark" onClick={auth.isAuthenticated ? ()=>navigate("/write") : signInToWrite}><Feather size={16}/>{auth.isAuthenticated ? "Start writing" : "Sign in to write"}<ArrowRight size={16}/></button></div> : <div className="story-grid">{stories.data?.map(story=><StoryCard key={story.id} story={story}/>)}</div>}
    </section>
    <section className="writer-callout"><div className="writer-callout-icon"><Feather size={22}/></div><div><span className="section-kicker">FOR THE IDEA YOU CAN'T SHAKE</span><h2>Give that plot bunny a home.</h2><p>Start with a title. Add the rest when you're ready.</p></div><Link href="/write" className="button button-outline">Open the editor <ArrowRight size={16}/></Link></section>
  </SiteShell>;
}
