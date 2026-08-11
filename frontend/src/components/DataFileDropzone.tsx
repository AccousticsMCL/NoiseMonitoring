import { Button, Group, Stack, Text } from "@mantine/core";
import { Dropzone, type FileWithPath } from "@mantine/dropzone";
import { notifications } from "@mantine/notifications";
import { IconUpload, IconX } from "@tabler/icons-react";
import { useRef, type ChangeEvent, type ReactNode } from "react";

const DATA_FILE_RE = /\.(csv|xlsx|xls)$/i;

function isAllowedDataFile(file: File): boolean {
  return DATA_FILE_RE.test(file.name);
}

interface Props {
  file: FileWithPath | null;
  onFileChange: (file: FileWithPath | null) => void;
  idleIcon: ReactNode;
  idlePrimary: string;
  idleSecondary?: string;
  fileKindLabel?: string;
}

export default function DataFileDropzone({
  file,
  onFileChange,
  idleIcon,
  idlePrimary,
  idleSecondary = "or click Browse to choose a file",
  fileKindLabel = "data",
}: Props) {
  const nativeInputRef = useRef<HTMLInputElement>(null);

  const pickFile = (files: FileWithPath[]) => {
    const next = files[0] ?? null;
    if (!next) return;
    if (!isAllowedDataFile(next)) {
      notifications.show({
        title: "Unsupported file type",
        message: "Use a .csv, .xlsx, or .xls file.",
        color: "yellow",
      });
      return;
    }
    onFileChange(next);
  };

  const onNativePick = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!next) return;
    pickFile([next as FileWithPath]);
  };

  return (
    <Stack gap="xs">
      {file && (
        <Text size="sm" c="teal.7" fw={500}>
          Attached: {file.name} ({Math.round(file.size / 1024)} KB)
        </Text>
      )}
      <Dropzone
        onDrop={pickFile}
        onDropAny={(accepted, rejected) => {
          if (accepted.length === 0 && rejected.length > 0) {
            const names = rejected.map((r) => r.file.name).join(", ");
            notifications.show({
              title: "File not accepted",
              message: names
                ? `${names}: use a .csv, .xlsx, or .xls ${fileKindLabel} file.`
                : `Use a .csv, .xlsx, or .xls ${fileKindLabel} file.`,
              color: "yellow",
            });
          }
        }}
        maxFiles={1}
        multiple={false}
        // Windows often reports Excel/CSV as application/octet-stream — do not filter by MIME.
        accept={undefined}
        // File System Access API breaks file picking on some Windows setups.
        useFsAccessApi={false}
        activateOnClick
      >
        <Group justify="center" gap="sm" mih={72} style={{ pointerEvents: "none" }}>
          <Dropzone.Accept>
            <IconUpload size={32} />
          </Dropzone.Accept>
          <Dropzone.Reject>
            <IconX size={32} />
          </Dropzone.Reject>
          <Dropzone.Idle>{idleIcon}</Dropzone.Idle>
          <Stack gap={2}>
            <Text size="sm" c="dimmed">
              {file ? "Drop a different file to replace" : idlePrimary}
            </Text>
            {!file && (
              <Text size="xs" c="dimmed">
                {idleSecondary}
              </Text>
            )}
          </Stack>
        </Group>
      </Dropzone>
      <input
        ref={nativeInputRef}
        type="file"
        accept=".csv,.xlsx,.xls"
        style={{ display: "none" }}
        onChange={onNativePick}
      />
      <Button variant="light" size="xs" onClick={() => nativeInputRef.current?.click()}>
        Browse…
      </Button>
    </Stack>
  );
}
