import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Home from "./pages/Home";
import StoryPage from "./pages/Story";
import ReaderPage from "./pages/Reader";
import WritePage from "./pages/Write";
import LibraryPage from "./pages/Library";
import AccountPage from "./pages/Account";

function Router() {
  return <Switch>
    <Route path="/" component={Home}/>
    <Route path="/account" component={AccountPage}/>
    <Route path="/story/:id" component={StoryPage}/>
    <Route path="/read/:storyId/:chapterId" component={ReaderPage}/>
    <Route path="/write/:id" component={WritePage}/>
    <Route path="/write" component={WritePage}/>
    <Route path="/library" component={LibraryPage}/>
    <Route path="/404" component={NotFound}/>
    <Route component={NotFound}/>
  </Switch>;
}

export default function App() {
  return <ErrorBoundary><ThemeProvider defaultTheme="light"><TooltipProvider><Toaster/><Router/></TooltipProvider></ThemeProvider></ErrorBoundary>;
}
