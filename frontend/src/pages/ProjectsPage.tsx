import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  IconAlertTriangle,
  IconChartLine,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import { Link, useNavigate } from "react-router-dom";

import { api } from "../api/client";

export default function ProjectsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["projects"],
    queryFn: api.listProjects,
  });

  const del = useMutation({
    mutationFn: (id: string) => api.deleteProject(id),
    onSuccess: () => {
      notifications.show({ title: "Deleted", message: "Project removed", color: "teal" });
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
    onError: (err: Error) =>
      notifications.show({ title: "Delete failed", message: err.message, color: "red" }),
  });

  if (isLoading) return <Loader />;
  if (error)
    return (
      <Alert color="red" icon={<IconAlertTriangle />}>
        {(error as Error).message}
      </Alert>
    );

  return (
    <Stack gap="lg" maw={1100} mx="auto">
      <Group justify="space-between">
        <Title order={2}>Saved projects</Title>
        <Button component={Link} to="/" leftSection={<IconPlus size={16} />}>
          New project
        </Button>
      </Group>

      {data && data.length === 0 && (
        <Text c="dimmed">No projects yet. Create one to get started.</Text>
      )}

      <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }}>
        {data?.map((p) => (
          <Card key={p.id} withBorder radius="md" p="md">
            <Stack gap="xs">
              <Group justify="space-between" align="flex-start">
                <Text fw={600} lineClamp={1}>
                  {p.name}
                </Text>
                <Badge variant="light">{p.num_locations} loc</Badge>
              </Group>
              <Text size="sm" c="dimmed">
                Survey date: {p.date_recorded}
              </Text>
              <Text size="xs" c="dimmed">
                Created {new Date(p.created_at).toLocaleString()}
              </Text>
              <Group justify="space-between" mt="sm">
                <Button
                  variant="light"
                  leftSection={<IconChartLine size={16} />}
                  onClick={() => navigate(`/projects/${p.id}`)}
                >
                  Open
                </Button>
                <ActionIcon
                  color="red"
                  variant="subtle"
                  onClick={() => {
                    if (confirm(`Delete project "${p.name}"?`)) del.mutate(p.id);
                  }}
                  aria-label="delete"
                >
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            </Stack>
          </Card>
        ))}
      </SimpleGrid>
    </Stack>
  );
}
