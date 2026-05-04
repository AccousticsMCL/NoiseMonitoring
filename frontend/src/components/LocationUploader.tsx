import { Group, Paper, Stack, Text, TextInput } from "@mantine/core";
import { Dropzone, type FileWithPath } from "@mantine/dropzone";
import { IconFileSpreadsheet, IconUpload, IconX } from "@tabler/icons-react";

export interface LocationUploaderValue {
  label: string;
  file: FileWithPath | null;
}

interface Props {
  index: number;
  value: LocationUploaderValue;
  onChange: (v: LocationUploaderValue) => void;
}

export default function LocationUploader({ index, value, onChange }: Props) {
  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          <Text fw={600}>Location {index}</Text>
          {value.file && (
            <Text size="sm" c="dimmed">
              {value.file.name} ({Math.round(value.file.size / 1024)} KB)
            </Text>
          )}
        </Group>

        <TextInput
          label="Label"
          placeholder={`e.g. NML ${index} - North boundary`}
          value={value.label}
          onChange={(e) => onChange({ ...value, label: e.currentTarget.value })}
        />

        <Dropzone
          onDrop={(files) => onChange({ ...value, file: files[0] ?? null })}
          maxFiles={1}
          accept={{
            "text/csv": [".csv"],
            "application/vnd.ms-excel": [".xls"],
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
              [".xlsx"],
          }}
        >
          <Group justify="center" gap="sm" mih={72} style={{ pointerEvents: "none" }}>
            <Dropzone.Accept>
              <IconUpload size={32} />
            </Dropzone.Accept>
            <Dropzone.Reject>
              <IconX size={32} />
            </Dropzone.Reject>
            <Dropzone.Idle>
              <IconFileSpreadsheet size={32} />
            </Dropzone.Idle>
            <Text size="sm" c="dimmed">
              {value.file
                ? "Drop a different file to replace"
                : "Drop the 15-min noise CSV/XLSX here"}
            </Text>
          </Group>
        </Dropzone>
      </Stack>
    </Paper>
  );
}
