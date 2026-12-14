import { Image, Pressable, Share, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { SheetFormHeader } from "@/components";
import { Typography } from "@/utils/typography";
import { showAlert } from "@/utils/toast";

const JoinCodePageSheet = () => {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ code?: string; teamName?: string }>();
  const code = typeof params.code === "string" ? params.code : "";
  const teamName = typeof params.teamName === "string" ? params.teamName : "the team";
  const qrUrl = code
    ? `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(code)}`
    : null;

  const share = async () => {
    try {
      await Share.share({
        message: `Join ${teamName} on Breakaway Roping (Rodeo Apps). Open Settings → Join a Team and enter: ${code}`,
      });
    } catch {
      // cancelled
    }
  };

  return (
    <View className="flex-1 bg-background">
      <SheetFormHeader
        title="Join code"
        onClose={() => router.back()}
        primaryAction={{ label: "Share", onPress: () => void share() }}
      />
      <View className="px-5 py-6 gap-y-6 items-center" style={{ paddingBottom: insets.bottom + 24 }}>
        <Typography.Body2 className="text-secondaryText text-center">
          Athletes scan this or type the code in Settings → Join a Team.
        </Typography.Body2>
        {qrUrl ? (
          <View className="bg-background rounded-2xl p-4">
            <Image source={{ uri: qrUrl }} style={{ width: 220, height: 220 }} />
          </View>
        ) : null}
        <Typography.Heading3 className="text-primaryText tracking-widest">
          {code}
        </Typography.Heading3>
        <Pressable
          onPress={() => {
            void share();
            showAlert("Share sheet opened", "success");
          }}
          className="flex-row items-center gap-x-2"
        >
          <Ionicons name="share-outline" size={18} color="#640817" />
          <Typography.Body2 className="text-primary">Share code</Typography.Body2>
        </Pressable>
      </View>
    </View>
  );
};

export default JoinCodePageSheet;
