import { AppShell, Burger, Group, NavLink, Stack, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconChartLine, IconFolders, IconWaveSawTool } from "@tabler/icons-react";
import { Link, Outlet, useLocation } from "react-router-dom";

import NavbarAnalysisChartFilters from "./components/NavbarAnalysisChartFilters";
import { AnalysisChartFiltersProvider } from "./contexts/AnalysisChartFiltersContext";

export default function App() {
  const [opened, { toggle }] = useDisclosure();
  const location = useLocation();

  return (
    <AnalysisChartFiltersProvider>
      <AppShell
        header={{ height: 60 }}
        navbar={{ width: 280, breakpoint: "sm", collapsed: { mobile: !opened } }}
        padding="md"
      >
        <AppShell.Header>
          <Group h="100%" px="md" align="center">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <IconWaveSawTool size={24} />
            <Title order={4}>Acoustics Analysis</Title>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar p="sm">
          <Stack gap="xs" align="stretch">
            <NavLink
              label="New project"
              leftSection={<IconChartLine size={18} />}
              component={Link}
              to="/"
              active={location.pathname === "/"}
            />
            <NavLink
              label="Saved projects"
              leftSection={<IconFolders size={18} />}
              component={Link}
              to="/projects"
              active={location.pathname.startsWith("/projects")}
            />
            <NavbarAnalysisChartFilters />
          </Stack>
        </AppShell.Navbar>

        <AppShell.Main>
          <Outlet />
        </AppShell.Main>
      </AppShell>
    </AnalysisChartFiltersProvider>
  );
}
