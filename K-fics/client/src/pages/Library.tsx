import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { ArrowRight, BookMarked, BookOpen, LockKeyhole } from "lucide-react";
import { SiteShell, StoryCover } from "@/components/SiteShell";
import { useAuth } from "@/_core/hooks/useAuth";
import { listLibrary } from "@/lib/kfics-data";

export default function LibraryPage() {
  const auth=useAuth(); const [,navigate]=useLocation();
  const library=useQuery({ queryKey: ["library", auth.user?.id], queryFn: listLibrary, enabled: auth.isAuthenticated });
  const signIn=()=>{try{sessionStorage.setItem("kfics-after-login","/library");}catch{/* optional */}navigate("/account");};
  if(!auth.isAuthenticated) return <SiteShell><div className="auth-wall"><div className="auth-wall-icon"><LockKeyhole size={24}/></div><span className="section-kicker">YOUR PERSONAL BOOKSHELF</span><h1>Keep your place.</h1><p>Sign in to save stories and pick up reading where you left off. Your sign-in will stay remembered across visits.</p><button className="button button-coral" onClick={signIn}>Sign in to open your library <ArrowRight size={16}/></button></div></SiteShell>;
  return <SiteShell><div className="page-wrap"><div className="page-title-row"><div><span className="section-kicker">YOUR READING LIST</span><h1>My library</h1><p>Stories you want to come back to, all in one place.</p></div><Link href="/" className="button button-outline"><BookOpen size={16}/> Discover stories</Link></div>
    {library.isLoading?<div className="page-loading">Opening your library…</div>:library.error?<div className="empty-shelf"><h3>Couldn't load your library</h3><p>{library.error.message}</p></div>:library.data?.length?<div className="library-list">{library.data.map(item=><div className="library-card" key={item.id}><StoryCover title={item.title} styleName={item.coverStyle} small/><div className="library-card-copy"><span className="eyebrow">{item.genre}</span><h3>{item.title}</h3><p>{item.summary}</p><div className="library-meta">{item.progressChapterId?<span><BookMarked size={14}/> Progress saved</span>:<span><BookOpen size={14}/> Saved for later</span>}</div></div><button className="button button-dark" onClick={()=>navigate(item.progressChapterId?`/read/${item.id}/${item.progressChapterId}`:`/story/${item.id}`)}>{item.progressChapterId?"Continue":"Open story"}<ArrowRight size={15}/></button></div>)}</div>:<div className="empty-shelf"><div className="empty-shelf-mark"><BookMarked size={24}/></div><span className="section-kicker">ROOM FOR YOUR NEXT FAVOURITE</span><h3>Your shelf is empty for now.</h3><p>When you find a story you love, save it here. No books or fan-fics are preloaded—your shelf grows with the community.</p><Link className="button button-dark" href="/"><BookOpen size={16}/> Explore the fresh shelves</Link></div>}</div></SiteShell>;
}
