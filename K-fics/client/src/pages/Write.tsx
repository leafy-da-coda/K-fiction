import { type FormEvent, useEffect, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, BookOpen, Check, Feather, FilePlus2, LockKeyhole, Plus, Save, Send } from "lucide-react";
import { SiteShell, StoryCover } from "@/components/SiteShell";
import { useAuth } from "@/_core/hooks/useAuth";
import { addChapter, createDraft, getMyStory, listMyStories, setPublished, updateStory } from "@/lib/kfics-data";
import { toast } from "sonner";

const genres = ["Fantasy", "Romance", "Fan fiction", "Mystery", "Sci-fi", "Poetry", "Other"];
export default function WritePage() {
  const [isEditor, routeParams] = useRoute("/write/:id");
  const id = isEditor ? Number(routeParams?.id) : null;
  const auth = useAuth();
  const [, navigate] = useLocation();
  const queryClient = useQueryClient();
  const drafts = useQuery({ queryKey: ["my-stories", auth.user?.id], queryFn: listMyStories, enabled: auth.isAuthenticated && !id });
  const story = useQuery({ queryKey: ["my-story", id], queryFn: () => getMyStory(id!), enabled: auth.isAuthenticated && Boolean(id) });
  const [title,setTitle]=useState(""); const [summary,setSummary]=useState(""); const [genre,setGenre]=useState("Fantasy");
  const [chapterTitle,setChapterTitle]=useState(""); const [content,setContent]=useState("");
  useEffect(()=>{if(story.data){setTitle(story.data.title);setSummary(story.data.summary);setGenre(story.data.genre);}},[story.data]);
  const refreshStories = async () => {
    await queryClient.invalidateQueries({ queryKey: ["my-stories"] });
    await queryClient.invalidateQueries({ queryKey: ["my-story"] });
    await queryClient.invalidateQueries({ queryKey: ["story"] });
    await queryClient.invalidateQueries({ queryKey: ["stories"] });
  };
  const create=useMutation({mutationFn: (draftTitle: string) => auth.user ? createDraft(auth.user,draftTitle) : Promise.reject(new Error("Sign in to write.")), onSuccess:async ({id:createdId})=>{await refreshStories();navigate(`/write/${createdId}`);toast.success("Draft started. Your work is saved to K-fics.");},onError:e=>toast.error(e.message)});
  const update=useMutation({mutationFn:()=>updateStory(id!,{title,summary,genre}),onSuccess:async()=>{await refreshStories();toast.success("Story details saved");},onError:e=>toast.error(e.message)});
  const add=useMutation({mutationFn:()=>addChapter(id!,chapterTitle||`Chapter ${(story.data?.chapters.length??0)+1}`,content),onSuccess:async()=>{await refreshStories();setChapterTitle("");setContent("");toast.success("Chapter added to your draft");},onError:e=>toast.error(e.message)});
  const publish=useMutation({mutationFn:()=>setPublished(id!,story.data?.status!=="published"),onSuccess:async()=>{await refreshStories();toast.success("Story status updated");},onError:e=>toast.error(e.message)});
  const signIn=()=>{try{sessionStorage.setItem("kfics-after-login","/write");}catch{/* optional */}navigate("/account");};
  const startDraft=()=>{const draftTitle=window.prompt("Give your story a working title");if(draftTitle?.trim())create.mutate(draftTitle.trim());};
  const saveDetails=(e:FormEvent)=>{e.preventDefault();if(id)update.mutate();};
  const saveChapter=(e:FormEvent)=>{e.preventDefault();if(id)add.mutate();};
  if(!auth.isAuthenticated) return <SiteShell><div className="auth-wall"><div className="auth-wall-icon"><LockKeyhole size={24}/></div><span className="section-kicker">A PRIVATE SPACE FOR YOUR WORDS</span><h1>Ready when you are.</h1><p>Sign in to start a draft, keep your work saved, and share it when it feels right. Your K-fics session will stay signed in across visits.</p><button className="button button-coral" onClick={signIn}>Sign in to write <ArrowRight size={16}/></button><Link className="text-link" href="/">Maybe later</Link></div></SiteShell>;
  if(!id) return <SiteShell><div className="page-wrap"><div className="page-title-row"><div><span className="section-kicker">YOUR NOTEBOOK</span><h1>My writing</h1><p>Drafts stay yours until you're ready to publish.</p></div><button className="button button-coral" disabled={create.isPending} onClick={startDraft}><Plus size={17}/> New story</button></div>
    {drafts.isLoading?<div className="page-loading">Opening your notebook…</div>:drafts.error?<div className="empty-shelf"><h3>Couldn't open your notebook</h3><p>{drafts.error.message}</p></div>:drafts.data?.length?<div className="draft-list">{drafts.data.map(draft=><Link key={draft.id} href={`/write/${draft.id}`} className="draft-row"><StoryCover title={draft.title} styleName={draft.coverStyle} small/><span className="draft-copy"><strong>{draft.title}</strong><small>{draft.status === "published" ? "Published · Keep editing" : "Draft · Only you can see this"} · Updated {new Date(draft.updatedAt).toLocaleDateString()}</small></span><ArrowRight size={18}/></Link>)}</div>:<div className="empty-shelf"><div className="empty-shelf-mark"><Feather size={24}/></div><span className="section-kicker">BLANK PAGE, BIG POTENTIAL</span><h3>Your stories will live here.</h3><p>No drafts yet. Give your idea a working title, then add a description and your first chapter.</p><button className="button button-dark" onClick={startDraft}><FilePlus2 size={16}/> Start a new draft</button></div>}</div></SiteShell>;
  if(story.isLoading) return <SiteShell><div className="page-loading">Opening your draft…</div></SiteShell>;
  if(story.error||!story.data) return <SiteShell><div className="empty-shelf"><h2>Draft not found</h2><p>{story.error?.message}</p><Link href="/write" className="button button-outline">Back to writing</Link></div></SiteShell>;
  return <SiteShell><div className="editor-wrap"><Link className="back-link" href="/write"><ArrowLeft size={16}/> My writing</Link><div className="editor-top"><div><span className="section-kicker">{story.data.status === "published" ? "PUBLISHED STORY" : "PRIVATE DRAFT"}</span><h1>Shape your story</h1><p>Your changes are saved when you choose Save details or Add chapter.</p></div><span className={`draft-status ${story.data.status}`}>{story.data.status === "published" ? "● Published" : "● Draft"}</span></div>
    <form onSubmit={saveDetails} className="editor-card"><div className="editor-card-head"><span>01</span><div><strong>Story details</strong><small>Set the scene before the first chapter.</small></div><button className="button button-outline button-small" disabled={update.isPending}><Save size={15}/> Save details</button></div>
      <label className="field-label">Story title<input maxLength={180} required value={title} onChange={e=>setTitle(e.target.value)} placeholder="A title readers will remember"/></label><label className="field-label">A short description<textarea maxLength={3000} rows={4} value={summary} onChange={e=>setSummary(e.target.value)} placeholder="What's this story about? A few lines is plenty."/></label><label className="field-label">Genre<select value={genre} onChange={e=>setGenre(e.target.value)}>{genres.map(g=><option key={g}>{g}</option>)}</select></label></form>
    <section className="editor-card"><div className="editor-card-head"><span>02</span><div><strong>Chapters <small className="chapter-count">{story.data.chapters.length}</small></strong><small>Break the story into easy-to-read parts.</small></div></div>
      {story.data.chapters.length>0&&<div className="draft-chapters">{story.data.chapters.map((chapter,index)=><div key={chapter.id}><span>{String(index+1).padStart(2,"0")}</span><strong>{chapter.title}</strong><Check size={15}/></div>)}</div>}
      <form onSubmit={saveChapter} className="chapter-form"><label className="field-label">Chapter title<input maxLength={180} value={chapterTitle} onChange={e=>setChapterTitle(e.target.value)} placeholder={`Chapter ${story.data.chapters.length+1}`}/></label><label className="field-label">Chapter text<textarea required minLength={1} maxLength={60000} rows={12} value={content} onChange={e=>setContent(e.target.value)} placeholder="Start writing here…\n\nSeparate paragraphs with a blank line."/></label><div className="form-bottom"><span>{content.length.toLocaleString()} / 60,000 characters</span><button className="button button-dark" disabled={add.isPending||!content.trim()}><Plus size={16}/> Add chapter</button></div></form>
    </section>
    <div className="publish-bar"><div><strong>Ready to share?</strong><span>Publishing makes your story visible to everyone.</span></div><button className={`button ${story.data.status === "published" ? "button-outline" : "button-coral"}`} disabled={publish.isPending} onClick={()=>publish.mutate()}>{story.data.status === "published" ? <><BookOpen size={16}/> Unpublish</> : <><Send size={16}/> Publish story</>}</button></div>
    </div></SiteShell>;
}
