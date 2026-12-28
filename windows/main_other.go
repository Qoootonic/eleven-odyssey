//go:build !windows

// Windows 以外では、中身を配る部分だけを動かして確かめる：go run . 完成したEXE 置き場所
package main

import (
	"fmt"
	"net/http"
	"os"
)

func main() {
	g, err := load(os.Args[1])
	if err != nil {
		panic(err)
	}
	l, err := listen(os.Args[2])
	if err != nil {
		panic(err)
	}
	fmt.Println(l.Addr())
	panic(http.Serve(l, g.handler(l.Addr().String())))
}
