import { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { Home, Shell } from "./layout/Shell";
import { Overview } from "./pages/Overview";
import { GameUi } from "./pages/GameUi";
import { EntitiesPage } from "./pages/Entities";
import { EntityPage } from "./pages/EntityDetail";
import { MapsPage } from "./pages/Maps";
import { AudioPage } from "./pages/Audio";
import { AgentPage } from "./pages/Agent";
import { ToolsPage } from "./pages/Tools";
import { SettingsPage } from "./pages/Settings";
import { ImportPage } from "./pages/Import";
import { NotFound } from "./components/common";
import { ImageLightbox } from "./components/ImageLightbox";
import { ChatAgentsPage } from "./pages/ChatAgents";
import { PluginsPage } from "./pages/Plugins";
import { PluginPageRoute } from "./pages/PluginPage";
import { refreshPlugins } from "./plugins";
import { ToolDialogHost } from "./tools/ToolDialog";

export default function App() {
  useEffect(() => { void refreshPlugins(); }, []);
  return (
    <HashRouter>
      <ImageLightbox />
      <ToolDialogHost />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/import" element={<ImportPage />} />
        <Route path="/p/:pid" element={<Shell />}>
          <Route index element={<Overview />} />
          <Route path="overview" element={<Overview />} />
          <Route path="ui" element={<GameUi />} />
          <Route path="k/:kind" element={<EntitiesPage />} />
          <Route path="e/:id" element={<EntityPage />} />
          <Route path="maps" element={<MapsPage />} />
          <Route path="audio" element={<AudioPage />} />
          <Route path="agent" element={<AgentPage />} />
          <Route path="tools" element={<ToolsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="settings/agents" element={<ChatAgentsPage />} />
          <Route path="settings/plugins" element={<PluginsPage />} />
          <Route path="x/:plugin/:page" element={<PluginPageRoute />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </HashRouter>
  );
}
