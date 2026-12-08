import { useEffect } from "react";
import { Link, useRoute, useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Bookmark, List } from "lucide-react";
import { SiteShell } from "@/components/SiteShell";
import { useAuth } from "@/_core/hooks/useAuth";
import { getReaderChapter, saveProgress } from "@/lib/kfics-data";
import { toast } from "sonner";

export default function ReaderPage() {
  const [, params] = useRoute("/read/:storyId/:chapterId");
  const storyId = Number(params?.storyId), chapterId = Number(params?.chapterId);
  const [, navigate] = useLocation();
  const auth = useAuth();
  const chapter = useQuery({ queryKey: ["chapter", storyId, chapterId], queryFn: () => getReaderChapter(storyId, chapterId), enabled: storyId > 0 && chapterId > 0 });
  const progress = useMutation({ mutationFn: () => saveProgress(storyId, chapterId), onError: e => toast.error(e.message) });
  useEffect(() => {
    if (chapter.data && auth.isAuthenticated) progress.mutate();
  // Save a reading marker once when the chapter or signed-in user changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapter.data?.chapter.id, auth.user?.id]);
  if (chapter.isLoading) return <SiteShell><div className="page-loading">Loading chapter…</div></SiteShell>;
  if (chapter.error || !chapter.data) return <SiteShell><div className="empty-shelf"><h2>Chapter not found</h2><p>{chapter.error?.message}</p><Link href="/" className="button button-outline">Back to discover</Link></div></SiteShell>;
  const { story, chapter: item } = chapter.data;
  const paragraphs = item.content.split(/\n\s*\n/).filter(Boolean);
  const keepForLater = () => {
    if (!auth.isAuthenticated) {
      try { sessionStorage.setItem("kfics-after-login", `/read/${storyId}/${chapterId}`); } catch { /* optional */ }
      navigate("/account");
      return;
    }
    progress.mutate(undefined, { onSuccess: () => toast.success("Reading progress saved to your library.") });
  };
  return <SiteShell><article className="reader-page">
    <div className="reader-topline"><Link href={`/story/${storyId}`}><ArrowLeft size={16}/> Story details</Link><span>{story.title}</span><button className="reader-chapters" onClick={()=>navigate(`/story/${storyId}`)}><List size={16}/> Chapters</button></div>
    <header className="reader-heading"><span className="section-kicker">{story.genre} · K-FICS</span><h1>{item.title}</h1><p>From <Link href={`/story/${storyId}`}>{story.title}</Link> by {story.authorId === auth.user?.id ? "you" : (story.authorName || "a K-fics writer")}</p></header>
    <div className="reading-copy">{paragraphs.map((paragraph,i)=><p key={i}>{paragraph}</p>)}</div>
    <div className="reader-end"><span>— End of this chapter —</span><p>Take a breath. Your place is saved when you're signed in.</p><div className="reader-end-actions"><Link href={`/story/${storyId}`} className="button button-outline"><List size={16}/> Chapter list</Link><button className="button button-coral" onClick={keepForLater}><Bookmark size={16}/> Keep for later</button></div></div>
    <div className="reader-next"><span>Finished reading?</span><button onClick={()=>navigate(`/story/${storyId}`)}>Return to the story <ArrowRight size={16}/></button></div>
  </article></SiteShell>;
}
