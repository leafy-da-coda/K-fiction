import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, BookOpen, ChevronLeft, Clock3, Feather, ShieldCheck } from "lucide-react";
import { useRoute, Link, useLocation } from "wouter";
import { SiteShell, StoryCover } from "@/components/SiteShell";
import { useAuth } from "@/_core/hooks/useAuth";
import { getStory, listLibrary, saveStory } from "@/lib/kfics-data";
import { toast } from "sonner";

export default function StoryPage() {
  const [, params] = useRoute("/story/:id");
  const id = Number(params?.id);
  const [, navigate] = useLocation();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const story = useQuery({ queryKey: ["story", id], queryFn: () => getStory(id), enabled: Number.isInteger(id) && id > 0 });
  const library = useQuery({ queryKey: ["library", auth.user?.id], queryFn: listLibrary, enabled: auth.isAuthenticated });
  const saved = library.data?.some(item => item.id === id) ?? false;
  const save = useMutation({
    mutationFn: () => saveStory(id, !saved),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["library"] }); toast.success(saved ? "Removed from your library" : "Saved to your library"); },
    onError: error => toast.error(error.message),
  });
  const logInToSave = () => {
    try { sessionStorage.setItem("kfics-after-login", `/story/${id}`); } catch { /* optional */ }
    navigate("/account");
  };
  if (story.isLoading) return <SiteShell><div className="page-loading">Opening story…</div></SiteShell>;
  if (story.error || !story.data) return <SiteShell><div className="empty-shelf"><h2>This story isn't here.</h2><p>{story.error?.message || "It may be a draft or have been removed."}</p><Link href="/" className="button button-outline">Back to discover</Link></div></SiteShell>;
  const item = story.data;
  const firstChapter = item.chapters[0];
  return <SiteShell><div className="page-wrap">
    <Link href="/" className="back-link"><ChevronLeft size={16}/> Back to discover</Link>
    <section className="story-detail">
      <div className="detail-cover"><StoryCover title={item.title} styleName={item.coverStyle}/><span className="detail-cover-caption">A K-FICS STORY</span></div>
      <div className="detail-copy"><span className="eyebrow">{item.genre} <span>·</span> Community original</span><h1>{item.title}</h1><div className="detail-author"><span className="avatar">{(item.authorName||"K").slice(0,1).toUpperCase()}</span><span>By <strong>{item.authorName || "K-fics author"}</strong></span><span className="verified"><ShieldCheck size={14}/> K-fics writer</span></div><p className="detail-description">{item.summary || "This story doesn't have a description yet."}</p>
        <div className="detail-stats"><span><BookOpen size={16}/>{item.chapters.length} {item.chapters.length === 1 ? "chapter" : "chapters"}</span><span><Clock3 size={16}/>{item.chapters.length ? "A new read" : "Coming soon"}</span></div>
        <div className="detail-actions"><button className="button button-coral" disabled={!firstChapter} onClick={()=>firstChapter && navigate(`/read/${item.id}/${firstChapter.id}`)}><BookOpen size={17}/>{firstChapter ? "Start reading" : "No chapters yet"}</button><button className={`button button-outline ${saved ? "saved" : ""}`} onClick={()=>auth.isAuthenticated ? save.mutate() : logInToSave()} disabled={save.isPending}><Bookmark size={16} fill={saved?"currentColor":"none"}/>{saved?"In your library":"Save to library"}</button></div>
      </div>
    </section>
    <section className="chapter-list-section"><div className="section-heading"><div><span className="section-kicker">INSIDE THE STORY</span><h2>Chapters <span className="count-bubble">{item.chapters.length}</span></h2></div></div>
      {item.chapters.length ? <div className="chapter-list">{item.chapters.map((chapter,index)=><button className="chapter-row" key={chapter.id} onClick={()=>navigate(`/read/${item.id}/${chapter.id}`)}><span className="chapter-number">{String(index+1).padStart(2,"0")}</span><span className="chapter-title">{chapter.title}</span><span className="chapter-open">Read <span>↗</span></span></button>)}</div> : <div className="empty-inline"><Feather size={18}/><span>The author hasn't added chapters yet. Check back later.</span></div>}
    </section>
  </div></SiteShell>;
}
